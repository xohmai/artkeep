/* 发布的公共流程：收集本地文件、按服务端的限制核对、新建工件或者追加版本。CLI 和 MCP 共用这一份。 */

import fs from "node:fs";
import { formatBytes } from "@artkeep/contract";
import type { Artifact, ArtifactVersion, Visibility } from "@artkeep/contract/types";
import type { ArtkeepClient } from "./api.ts";
import { looksLikeArtifactId } from "./artifacts.ts";
import { CliError } from "./errors.ts";
import { collectLocalPaths, defaultTitleFor, detectProjectName } from "./files.ts";

export interface PublishOptions {
  /** 给已有工件追加版本时写它的 ID */
  artifactId?: string;
  title?: string;
  description?: string;
  tags?: string[];
  /** 归入哪个项目。不写的话，在 git 仓库里就用仓库所在的目录名 */
  project?: string;
  /** 可见范围：private（仅自己可见）或 team（团队可见）。不写按站点默认设置 */
  visibility?: Visibility;
  mainPath?: string;
  message?: string;
  /** 追加版本时可以带上：线上的版本比它新就拒绝 */
  baseline?: number;
  source: "cli" | "mcp";
}

export interface PublishResult {
  artifact: Artifact;
  /** 刚发上去的那个版本 */
  version: ArtifactVersion;
  /** 这个版本的文件总字节数 */
  size: number;
  /** 是不是追加出来的版本 */
  appended: boolean;
}

/** 上传之前先按服务端的限制核对一遍，省得传到一半才被拒 */
async function assertWithinLimits(client: ArtkeepClient, files: { path: string; size: number }[]): Promise<void> {
  const { limits } = await client.meta();
  if (files.length > limits.maxFilesPerVersion) {
    throw new CliError(`一共 ${files.length} 个文件，超过每个版本最多 ${limits.maxFilesPerVersion} 个的上限`, "too_many_files");
  }
  const oversized = files.find((file) => file.size > limits.maxFileSize);
  if (oversized) {
    throw new CliError(`「${oversized.path}」有 ${formatBytes(oversized.size)}，超过单个文件 ${formatBytes(limits.maxFileSize)} 的上限`, "file_too_large");
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > limits.maxVersionSize) {
    throw new CliError(`文件加起来有 ${formatBytes(total)}，超过每个版本 ${formatBytes(limits.maxVersionSize)} 的上限`, "version_too_large");
  }
}

/**
 * 发布一批本地路径。
 * @param guard 收到每个文件的真实路径：MCP 用它确认文件在允许读取的目录里
 */
export async function publishPaths(
  client: ArtkeepClient,
  targets: string[],
  options: PublishOptions,
  guard: (absolutePath: string) => void = () => {},
): Promise<PublishResult> {
  // 没明说要追加给谁时，看第一个参数像不像工件 ID（而且磁盘上没有这个名字）
  const fromTarget = options.artifactId === undefined && targets.length >= 2 && looksLikeArtifactId(targets[0]) && !fs.existsSync(targets[0]);
  const appendId = options.artifactId ?? (fromTarget ? targets[0] : "");
  // 只有 ID 是从参数里认出来的时候才占掉第一个参数
  const paths = fromTarget ? targets.slice(1) : targets;
  const files = collectLocalPaths(paths);
  for (const file of files) guard(fs.realpathSync(file.absPath));
  const uploads = files.map((file) => ({ path: file.relPath, absPath: file.absPath, size: file.size }));
  await assertWithinLimits(client, uploads);

  // 在 git 仓库里就把仓库名当项目名，这是最常见的情况
  const project = options.project?.trim() || detectProjectName(paths[0]);
  const common = { title: options.title?.trim() || defaultTitleFor(paths[0]), mainPath: options.mainPath, message: options.message, source: options.source };
  const artifact = appendId
    ? await client.appendVersion(appendId, { ...common, baseline: options.baseline }, uploads)
    : await client.publish(
        { ...common, description: options.description, tags: options.tags, projectName: project, visibility: options.visibility },
        uploads,
      );
  const version = artifact.versions[artifact.versions.length - 1];
  return { artifact, version, size: version.files.reduce((sum, file) => sum + file.size, 0), appended: appendId !== "" };
}
