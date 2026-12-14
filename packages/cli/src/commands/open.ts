/* 在浏览器里打开工件。 */

import type { Command } from "commander";
import { ArtkeepClient } from "../api.ts";
import { artifactUrl, locateFile, pickVersion } from "../artifacts.ts";
import { openInBrowser } from "../browser.ts";
import { resolveAuth } from "../config.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { err, out, printJson } from "../output.ts";
import { versionNumber } from "./get.ts";

interface OpenOptions {
  /** commander 已经把它转成数字了 */
  v?: number;
  path?: string;
}

export function addOpenCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("open")
      .argument("<id>", "工件 ID")
      .description("在浏览器里打开工件")
      // 不叫 --version：那个名字被 commander 拿来打印程序自己的版本号了
      .option("-v <版本号>", "打开哪个版本，默认最新的", versionNumber)
      .option("--path <文件>", "打开哪个文件，默认是主文件")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<OpenOptions>(command);
    const auth = resolveAuth(overridesOf(command));
    // 先读一遍：版本和文件确实存在，链接才是对的
    const detail = await new ArtkeepClient(auth).get(id);
    const version = pickVersion(detail, options.v);
    const file = options.path ? locateFile(version, options.path) : undefined;
    const url = artifactUrl(auth.server, detail.artifact.id, { version: options.v ? version.number : undefined, path: file?.path });
    if (wantsJson(command)) {
      printJson({ url });
    } else {
      out(url);
    }
    // 提示走标准错误，不搅混标准输出上的结果
    if (!openInBrowser(url)) err("没能自动打开浏览器，请手动打开上面的地址");
  });
}
