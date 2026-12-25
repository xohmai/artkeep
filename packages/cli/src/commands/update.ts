/* 编辑工件信息：修改标题、描述、标签、所属项目或可见范围。 */

import type { Command } from "commander";
import { ApiError, VISIBILITY_LABEL } from "@artkeep/contract";
import type { ArtifactDetail, UpdateArtifactInput, Visibility } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { artifactUrl, mergeTags } from "../artifacts.ts";
import { resolveAuth } from "../config.ts";
import { CliError } from "../errors.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { out, printJson, renderFields } from "../output.ts";

interface UpdateOptions {
  title?: string;
  description?: string;
  clearDescription?: boolean;
  tag?: string[];
  addTag?: string[];
  removeTag?: string[];
  clearTags?: boolean;
  project?: string;
  clearProject?: boolean;
  team?: boolean;
  private?: boolean;
}

/** 收集可重复选项，未传入时保持 undefined（不要设默认 []） */
function collectOptional(value: string, previous?: string[]): string[] {
  return previous ? previous.concat([value]) : [value];
}

export function addUpdateCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("update")
      .argument("<id>", "工件 ID")
      .description("修改工件的标题、描述、标签、项目或可见范围。只有创建者和管理员能修改")
      .option("--title <标题>", "新的标题（1 到 120 个字）")
      .option("--description <描述>", "新的描述（最多 500 个字；传空字符串可清空）")
      .option("--clear-description", "清空描述")
      .option("--tag <标签>", "替换全部标签，最多 8 个，可以重复", collectOptional)
      .option("--add-tag <标签>", "追加标签，可以重复", collectOptional)
      .option("--remove-tag <标签>", "移除标签（不区分大小写），可以重复", collectOptional)
      .option("--clear-tags", "清空全部标签")
      .option("--project <项目>", "归入指定项目（还没有的话会新建；传空字符串移出项目）")
      .option("--clear-project", "移出当前项目")
      .option("--team", "在团队中开放，所有登录成员可见")
      .option("--private", "仅自己（和管理员）可见")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<UpdateOptions>(command);
    if (options.team && options.private) {
      throw new CliError("--team 和 --private 不能同时使用", "bad_visibility");
    }
    if (options.description !== undefined && options.clearDescription) {
      throw new CliError("--description 和 --clear-description 不能同时使用", "bad_options");
    }
    if (options.project !== undefined && options.clearProject) {
      throw new CliError("--project 和 --clear-project 不能同时使用", "bad_options");
    }
    if (options.tag !== undefined && (options.addTag !== undefined || options.removeTag !== undefined || options.clearTags)) {
      throw new CliError("--tag 不能和 --add-tag、--remove-tag 或 --clear-tags 同时使用", "bad_options");
    }
    if (options.clearTags && (options.addTag !== undefined || options.removeTag !== undefined)) {
      throw new CliError("--clear-tags 不能和 --add-tag 或 --remove-tag 同时使用", "bad_options");
    }

    const patch: UpdateArtifactInput = {};
    if (options.title !== undefined) patch.title = options.title;
    if (options.clearDescription) patch.description = "";
    else if (options.description !== undefined) patch.description = options.description;
    if (options.clearProject) patch.projectName = "";
    else if (options.project !== undefined) patch.projectName = options.project;
    if (options.team || options.private) {
      patch.visibility = (options.team ? "team" : "private") as Visibility;
    }

    const needsMerge = options.addTag !== undefined || options.removeTag !== undefined;
    if (options.clearTags) patch.tags = [];
    else if (options.tag !== undefined) patch.tags = options.tag;

    if (!needsMerge && Object.keys(patch).length === 0) {
      throw new CliError("请至少指定一项要修改的内容（如 --title、--description、--tag、--add-tag、--remove-tag、--project、--team 或 --private）", "empty_patch");
    }

    const auth = resolveAuth(overridesOf(command));
    const client = new ArtkeepClient(auth);
    let loaded: ArtifactDetail | null = null;
    if (needsMerge) {
      loaded = await client.get(id);
      patch.tags = mergeTags(loaded.artifact.tags, options.addTag ?? [], options.removeTag ?? []);
    }

    const artifact = await client.updateArtifact(id, patch);

    let projectName: string | null = null;
    if (patch.projectName !== undefined) {
      projectName = (patch.projectName ?? "").trim() || null;
    } else if (artifact.projectId === null) {
      projectName = null;
    } else if (loaded && loaded.artifact.projectId === artifact.projectId) {
      projectName = loaded.projectName;
    } else {
      try {
        projectName = (await client.get(artifact.id)).projectName;
      } catch (error) {
        if (error instanceof ApiError && error.status === 403 && error.code === "missing_scope") {
          projectName = null;
        } else {
          throw error;
        }
      }
    }

    const url = artifactUrl(auth.server, artifact.id);
    if (wantsJson(command)) {
      printJson({
        id: artifact.id,
        title: artifact.title,
        description: artifact.description,
        tags: artifact.tags,
        project: projectName,
        visibility: artifact.visibility,
        updatedAt: artifact.updatedAt,
        url,
      });
      return;
    }

    out(`已更新「${artifact.title}」`);
    out(
      renderFields([
        ["描述", artifact.description || "—"],
        ["标签", artifact.tags.length > 0 ? artifact.tags.map((tag) => `#${tag}`).join("  ") : "—"],
        ["项目", projectName ?? "未归入项目"],
        ["可见", VISIBILITY_LABEL[artifact.visibility]],
        ["链接", url],
      ]),
    );
  });
}
