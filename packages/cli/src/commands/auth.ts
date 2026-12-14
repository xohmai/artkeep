/* 登录、退出登录、查看当前用的是哪个账号。 */

import type { Command } from "commander";
import { ROLE_LABEL } from "@artkeep/contract";
import { ArtkeepClient, type LoginResult } from "../api.ts";
import { clearConfig, resolveAuth, resolveOptionalServer, writeConfig } from "../config.ts";
import { openInBrowser } from "../browser.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { err, formatTime, out, printJson, renderFields } from "../output.ts";

/** 什么都没配置时先按本机的默认端口试 */
const DEFAULT_SERVER = "http://localhost:8787";

interface LoginOptions {
  token?: string;
  name: string;
}

export function addAuthCommands(program: Command): void {
  // login 的 --token 就是用密钥登录，和别的命令里「用这把密钥连接」是同一个选项，所以这里单独写，不再套公共的那三个
  program
    .command("login")
    .description("登录：在浏览器里确认，或者直接给一把 API 密钥")
    .option("--token <密钥>", "用在管理后台创建的 API 密钥登录，不打开浏览器")
    .option("--server <地址>", "Artkeep 服务端地址，也可用环境变量 ARTKEEP_SERVER")
    .option("--config <文件>", "保存登录凭证的文件，默认 ~/.artkeep")
    .option("--name <名字>", "这一端叫什么，会显示在授权页和密钥列表里", "Artkeep CLI")
    .option(JSON_FLAG, JSON_HELP)
    .action(async (_options: unknown, command: Command) => {
      const options = settingsOf<LoginOptions>(command);
      const overrides = overridesOf(command);
      const json = wantsJson(command);
      const server = resolveOptionalServer(overrides) ?? DEFAULT_SERVER;
      // 输出 JSON 时，给人看的提示都走标准错误
      const say = json ? err : out;
      const given = options.token?.trim() || process.env.ARTKEEP_TOKEN?.trim();

      let result: LoginResult;
      if (given) {
        // 给了密钥就先确认它是谁的、还有没有效
        const checked = await new ArtkeepClient({ server, token: given }).me();
        result = { server, token: given, user: checked.user, keyPrefix: checked.key?.prefix ?? "" };
      } else {
        result = await new ArtkeepClient({ server }).login({
          clientName: options.name,
          onCode: (info) => {
            say(`请在浏览器里打开：${info.verificationUrl}`);
            say(`打开后核对并输入登录码：${info.userCode}`);
            say(`（登录码 ${Math.round(info.expiresIn / 60)} 分钟内有效）`);
            if (openInBrowser(info.verificationUrl)) say("已经试着帮你打开浏览器。没有打开的话，请手动打开上面的地址");
            say("等你确认……");
          },
        });
      }

      // 本机只留认人用的三项
      const user = { id: result.user.id, name: result.user.name, handle: result.user.handle };
      writeConfig({ server: result.server, token: result.token, user, keyPrefix: result.keyPrefix }, overrides.configPath);
      if (json) {
        printJson({ server: result.server, user, keyPrefix: result.keyPrefix });
        return;
      }
      out(`已登录：${user.name}（${user.handle}）`);
      // 密钥的开头几位由服务端给，末尾自带省略号
      out(
        renderFields([
          ["服务端", result.server],
          ["凭证", `${result.keyPrefix}（管理后台的「API 密钥」里可以吊销）`],
        ]),
      );
    });

  addConnectionOptions(
    program
      .command("logout")
      .description("退出登录：删掉本机保存的凭证")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (_options: unknown, command: Command) => {
    const removed = clearConfig(overridesOf(command).configPath);
    if (wantsJson(command)) {
      printJson({ ok: true, removed, envTokenSet: Boolean(process.env.ARTKEEP_TOKEN) });
      return;
    }
    out(removed ? "已经退出登录，本机保存的凭证已删除" : "本机没有保存登录凭证");
    out("这把密钥本身还有效。不想让它继续有效的话，请到管理后台的「API 密钥」里吊销");
    if (process.env.ARTKEEP_TOKEN) out("注意：环境变量 ARTKEEP_TOKEN 还设着，它仍然会被用到");
  });

  addConnectionOptions(
    program
      .command("whoami")
      .description("查看现在用哪个账号登录、连的是哪个服务端")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (_options: unknown, command: Command) => {
    const auth = resolveAuth(overridesOf(command));
    const { user, key } = await new ArtkeepClient(auth).me();
    if (wantsJson(command)) {
      printJson({ server: auth.server, user, key });
      return;
    }
    const credential = key
      ? `API 密钥 ${key.prefix}，${key.expiresAt === null ? "长期有效" : `${formatTime(key.expiresAt)} 到期`}`
      : "网页登录";
    out(
      renderFields([
        ["账号", `${user.name}（${user.handle}）`],
        ["角色", ROLE_LABEL[user.role]],
        ["服务端", auth.server],
        ["凭证", credential],
      ]),
    );
  });
}
