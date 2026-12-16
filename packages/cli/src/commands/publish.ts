/* 发布：新建工件，或者给已有的工件追加一个版本。 */

import type { Command } from "commander";
import { VISIBILITY_LABEL, formatBytes } from "@artkeep/contract";
import type { Visibility } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { artifactUrl } from "../artifacts.ts";
import { resolveAuth } from "../config.ts";
import { CliError } from "../errors.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, collect, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { publishPaths } from "../publish.ts";
import { indent, out, printJson, renderFields } from "../output.ts";
import { versionNumber } from "./get.ts";

interface PublishOptions {
  title?: string;
  description?: string;
  tag?: string[];
  project?: string;
  main?: string;
  message?: string;
  baseline?: number;
  team?: boolean;
  private?: boolean;
}

/** 文件清单里最多列这么多，免得整个目录刷屏 */
const LISTING_LIMIT = 15;

export function addPublishCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("publish")
      .argument("<目标...>", "要发布的文件或目录。要追加版本时，第一个参数写工件 ID")
      .description("发布文件或目录，目录里的文件按相对路径保留。第一个参数是工件 ID 时，给它追加一个新版本")
      .option("--title <标题>", "标题。不写就用文件名或目录名")
      .option("--description <描述>", "描述，最多 500 个字")
      .option("--tag <标签>", "标签，最多 8 个，可以重复", collect, [])
      .option("--project <项目>", "归入哪个项目。不写的话，在 git 仓库里就用仓库所在的目录名")
      .option("--main <文件路径>", "默认打开的文件（版本内的相对路径）。不写由服务端挑")
      .option("--message <说明>", "这个版本的发布说明")
      .option("--baseline <版本号>", "追加版本时的基线版本号，线上已有更新版本时拒绝覆盖", versionNumber)
      .option("--team", "在团队中开放，所有登录成员可见")
      .option("--private", "仅自己（和管理员）可见")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (targets: string[], _options: unknown, command: Command) => {
    const options = settingsOf<PublishOptions>(command);
    if (options.team && options.private) {
      throw new CliError("--team 和 --private 不能同时使用", "bad_visibility");
    }
    const visibility: Visibility | undefined = options.team ? "team" : options.private ? "private" : undefined;
    const auth = resolveAuth(overridesOf(command));
    const { artifact, version, size, appended } = await publishPaths(new ArtkeepClient(auth), targets, {
      title: options.title,
      description: options.description,
      tags: options.tag,
      project: options.project,
      visibility,
      mainPath: options.main,
      message: options.message,
      baseline: options.baseline,
      source: "cli",
    });
    const url = artifactUrl(auth.server, artifact.id);

    if (wantsJson(command)) {
      printJson({
        id: artifact.id,
        title: artifact.title,
        visibility: artifact.visibility,
        version: version.number,
        mainPath: version.mainPath,
        fileCount: version.files.length,
        size,
        url,
        files: version.files.map((file) => file.path),
      });
      return;
    }

    out(appended ? `已经给「${artifact.title}」追加 v${version.number}` : `已经发布「${artifact.title}」`);
    out(
      renderFields([
        ["链接", url],
        ["可见", VISIBILITY_LABEL[artifact.visibility]],
        ["内容", `v${version.number}，${version.files.length} 个文件，${formatBytes(size)}`],
      ]),
    );
    if (version.files.length > 1) {
      const shown = version.files.slice(0, LISTING_LIMIT).map((file) => `${file.path}  ${formatBytes(file.size)}`);
      const more = version.files.length > LISTING_LIMIT ? [`……还有 ${version.files.length - LISTING_LIMIT} 个`] : [];
      out(indent([...shown, ...more].join("\n")));
    }
  });
}
