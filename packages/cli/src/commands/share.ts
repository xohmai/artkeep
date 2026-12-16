/* 分享：创建链接、撤回链接，以及删除工件。 */

import type { Command } from "commander";
import { InvalidArgumentError } from "commander";
import { VISIBILITIES, VISIBILITY_LABEL } from "@artkeep/contract";
import type { ShareLink, Visibility } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { artifactUrl, shareUrl } from "../artifacts.ts";
import { resolveAuth } from "../config.ts";
import { CliError } from "../errors.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { confirm, formatTime, out, printJson, promptHidden, renderFields } from "../output.ts";

/** 服务端允许的最长有效期 */
const MAX_DAYS = 3650;

function days(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > MAX_DAYS) {
    throw new InvalidArgumentError(`要写 1 到 ${MAX_DAYS} 之间的整数（天）`);
  }
  return number;
}

interface ShareOptions {
  days?: number;
  passphrase?: string | true;
  download: boolean;
}

interface UnshareOptions {
  share?: string;
}

interface DeleteOptions {
  yes?: boolean;
}

/** 分享链接现在的状态，撤回时只看还有效的 */
function isActive(share: ShareLink): boolean {
  return share.revokedAt === null && (share.expiresAt === null || share.expiresAt > Date.now());
}

function describe(link: ShareLink, server: string): [label: string, value: string][] {
  return [
    ["链接", shareUrl(server, link.token)],
    ["有效期", link.expiresAt === null ? "长期有效，直到撤回" : `${formatTime(link.expiresAt)} 失效`],
    ["口令", link.hasPassphrase ? "要口令（只显示这一次，请记好）" : "不需要口令"],
    ["下载", link.allowDownload ? "允许下载原件" : "只能在线查看"],
  ];
}

export function addShareCommands(program: Command): void {
  addConnectionOptions(
    program
      .command("share")
      .argument("<id>", "工件 ID")
      .description("创建分享链接。拿到链接的人不用登录就能看，始终指向最新的版本")
      .option("--days <天数>", `多少天后失效，不写就长期有效（最长 ${MAX_DAYS} 天）`, days)
      // 不带值时值是 true：交互式终端里再安全地提示输入，口令不会留在命令历史里
      .option("--passphrase [口令]", "设一个口令。不带值的话会提示你输入，屏幕上不回显")
      .option("--no-download", "只允许在线查看，不允许下载")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<ShareOptions>(command);
    const auth = resolveAuth(overridesOf(command));
    const json = wantsJson(command);
    const passphrase =
      options.passphrase === true ? await promptHidden(json ? "口令：" : "给这条链接设个口令：") : options.passphrase;
    if (passphrase !== undefined && passphrase.length === 0) {
      throw new CliError("口令不能是空的。不想设口令就不要写 --passphrase", "bad_passphrase");
    }
    const client = new ArtkeepClient(auth);
    // 先读一遍：提示里用标题，工件不存在的话也在这里就报出来
    const { artifact } = await client.get(id);
    const link = await client.share(artifact.id, {
      expiresDays: options.days ?? null,
      passphrase,
      allowDownload: options.download,
    });
    if (wantsJson(command)) {
      printJson({
        id: link.id,
        token: link.token,
        url: shareUrl(auth.server, link.token),
        expiresAt: link.expiresAt,
        hasPassphrase: link.hasPassphrase,
        allowDownload: link.allowDownload,
      });
      return;
    }
    out(`「${artifact.title}」的分享链接建好了`);
    out(renderFields(describe(link, auth.server)));
  });

  addConnectionOptions(
    program
      .command("unshare")
      .argument("<id>", "工件 ID")
      .description("撤回分享链接，撤回后立刻打不开。不指定哪一条的话，撤回这个工件所有还有效的分享")
      .option("--share <链接>", "只撤回这一条：分享链接的 ID，或者把整条链接地址贴过来")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<UnshareOptions>(command);
    const auth = resolveAuth(overridesOf(command));
    const client = new ArtkeepClient(auth);
    const detail = await client.get(id);
    const wanted = options.share?.trim();
    let targets: ShareLink[];
    if (!wanted) {
      targets = detail.shares.filter(isActive);
    } else {
      const found = detail.shares.find((share) => share.id === wanted || share.token === wanted || wanted.includes(share.token));
      if (!found) throw new CliError(`「${detail.artifact.title}」没有这样一条分享链接`, "not_found");
      targets = [found];
    }
    for (const share of targets) await client.revokeShare(id, share.id);
    const result = targets.map((share) => ({ id: share.id, url: shareUrl(auth.server, share.token) }));
    if (wantsJson(command)) {
      printJson({ revoked: result });
      return;
    }
    if (result.length === 0) {
      out(`「${detail.artifact.title}」现在没有有效的分享链接`);
      return;
    }
    out(`已经撤回 ${result.length} 条分享链接：`);
    for (const item of result) out(`  ${item.url}`);
  });

  addConnectionOptions(
    program
      .command("visibility")
      .argument("<id>", "工件 ID")
      .argument("<范围>", "可见范围：private（仅自己可见）或 team（在团队中开放）")
      .description("调整工件在团队内的可见范围。只有创建者和管理员能调整")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, target: string, _options: unknown, command: Command) => {
    const normalized = target.trim().toLowerCase();
    if (!(VISIBILITIES as readonly string[]).includes(normalized)) {
      throw new InvalidArgumentError(`可见范围只能是 ${VISIBILITIES.join(" 或 ")}`);
    }
    const visibility = normalized as Visibility;
    const auth = resolveAuth(overridesOf(command));
    const client = new ArtkeepClient(auth);
    const artifact = await client.setVisibility(id, visibility);
    const url = artifactUrl(auth.server, artifact.id);
    if (wantsJson(command)) {
      printJson({ id: artifact.id, title: artifact.title, visibility: artifact.visibility, url });
      return;
    }
    out(`「${artifact.title}」已设为「${VISIBILITY_LABEL[artifact.visibility]}」`);
    out(renderFields([["链接", url]]));
  });

  addConnectionOptions(
    program
      .command("delete")
      .argument("<id>", "工件 ID")
      .description("删除工件。所有版本、文件、评论和分享链接一并删除，没法恢复")
      .option("--yes", "不用再问我，直接删")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<DeleteOptions>(command);
    const client = new ArtkeepClient(resolveAuth(overridesOf(command)));
    const { artifact } = await client.get(id);
    if (!options.yes) {
      const ok = await confirm(`删除「${artifact.title}」？它有 ${artifact.versions.length} 个版本，删了没法恢复`);
      if (!ok) {
        if (wantsJson(command)) {
          printJson({ ok: false, deleted: false, id: artifact.id, title: artifact.title });
          return;
        }
        out("没有删除");
        return;
      }
    }
    await client.deleteArtifact(artifact.id);
    if (wantsJson(command)) {
      printJson({ ok: true, id: artifact.id, title: artifact.title });
      return;
    }
    out(`已经删除「${artifact.title}」`);
  });
}
