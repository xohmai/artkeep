/* 读取：看工件的信息，或者取出某个文件。 */

import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { InvalidArgumentError } from "commander";
import { VISIBILITY_LABEL, formatBytes } from "@artkeep/contract";
import type { ArtifactDetail, ArtifactFile, ArtifactVersion } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { artifactUrl, contentOf, isPrintable, locateFile, pickVersion } from "../artifacts.ts";
import { resolveAuth } from "../config.ts";
import { CliError } from "../errors.ts";
import { safeResolveInside } from "../files.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { clip, formatTime, indent, out, printJson, renderFields, renderTable } from "../output.ts";
import { formatCommentJson, sortCommentsChronologically } from "./comment.ts";

/** 直接打印到终端的文件上限。再大的文件下载下来看更合适 */
const PRINT_LIMIT = 5 * 1024 * 1024;

/** 版本号：从 1 开始的整数 */
export function versionNumber(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new InvalidArgumentError("版本号是从 1 开始的整数");
  return number;
}

interface GetOptions {
  path?: string;
  /** commander 已经把它转成数字了 */
  v?: number;
  out?: string;
}

const authorName = (detail: ArtifactDetail, id: string): string => detail.authors[id]?.name ?? "已删除的成员";

function versionJson(detail: ArtifactDetail, version: ArtifactVersion) {
  return {
    number: version.number,
    createdAt: version.createdAt,
    author: authorName(detail, version.authorId),
    source: version.source,
    message: version.message,
    mainPath: version.mainPath,
    files: version.files.map((file) => ({ path: file.path, size: file.size, kind: file.kind })),
  };
}

/** 给了 --out 时算出落到哪个文件。已经是个目录的话，放进去用原来的文件名 */
function targetFor(outPath: string, file: ArtifactFile): string {
  const resolved = path.resolve(outPath);
  try {
    if (fs.statSync(resolved).isDirectory()) return path.join(resolved, path.basename(file.path));
  } catch {
    // 还不存在，就按新文件处理
  }
  return resolved;
}

export function addGetCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("get")
      .argument("<id>", "工件 ID")
      .description("查看工件的信息（版本和文件清单）。指定 --path 时取出那个文件")
      .option("--path <文件>", "版本内的文件路径。给了它就取出这个文件")
      // 不叫 --version：那个名字被 commander 拿来打印程序自己的版本号了，两个同时存在会冲突
      .option("-v <版本号>", "看哪个版本，默认最新的", versionNumber)
      .option("--out <位置>", "下载到本地：取单个文件时写文件名；不给 --path 时写目录，下载整个版本")
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, _options: unknown, command: Command) => {
    const options = settingsOf<GetOptions>(command);
    const auth = resolveAuth(overridesOf(command));
    const client = new ArtkeepClient(auth);
    const detail = await client.get(id);
    const artifact = detail.artifact;
    const version = pickVersion(detail, options.v);
    const file = options.path ? locateFile(version, options.path) : undefined;

    /* ---------- 下载 ---------- */
    if (file && options.out) {
      const target = targetFor(options.out, file);
      await client.downloadFile(contentOf(file), target);
      if (wantsJson(command)) {
        printJson({ id: artifact.id, version: version.number, path: file.path, size: file.size, out: target });
        return;
      }
      out(`已经下载到 ${target}`);
      return;
    }
    if (options.out) {
      const dir = path.resolve(options.out);
      const saved: { path: string; size: number; out: string }[] = [];
      for (const item of version.files) {
        const dest = safeResolveInside(dir, item.path);
        await client.downloadFile(contentOf(item), dest);
        saved.push({ path: item.path, size: item.size, out: dest });
      }
      if (wantsJson(command)) {
        printJson({ id: artifact.id, version: version.number, out: dir, fileCount: saved.length, files: saved });
        return;
      }
      out(`已经把 v${version.number} 的 ${version.files.length} 个文件下载到 ${dir}`);
      return;
    }

    /* ---------- 取出文本 ---------- */
    if (file) {
      if (!isPrintable(file)) {
        throw new CliError(`「${file.path}」是 ${file.kind} 类型的文件，没法当成文字打印。请用 --out <文件名> 下载`, "not_text");
      }
      const content = await client.fileText(contentOf(file), PRINT_LIMIT);
      if (wantsJson(command)) {
        printJson({ id: artifact.id, version: version.number, path: file.path, size: file.size, kind: file.kind, content });
        return;
      }
      process.stdout.write(content);
      return;
    }

    /* ---------- 信息 ---------- */
    const url = artifactUrl(auth.server, artifact.id);
    if (wantsJson(command)) {
      printJson({
        id: artifact.id,
        title: artifact.title,
        description: artifact.description,
        tags: artifact.tags,
        project: detail.projectName,
        visibility: artifact.visibility,
        creator: authorName(detail, artifact.createdById),
        createdAt: artifact.createdAt,
        updatedAt: artifact.updatedAt,
        url,
        commentCount: detail.comments.length,
        comments: sortCommentsChronologically(detail.comments).map((item) => formatCommentJson(detail, item)),
        versions: artifact.versions.map((item) => versionJson(detail, item)),
        files: version.files.map((item) => ({ path: item.path, size: item.size, kind: item.kind })),
      });
      return;
    }

    out(`「${artifact.title}」`);
    out(
      indent(
        renderFields([
          ["描述", artifact.description || "—"],
          ["标签", artifact.tags.length > 0 ? artifact.tags.map((tag) => `#${tag}`).join("  ") : "—"],
          ["项目", detail.projectName ?? "未归入项目"],
          ["可见", VISIBILITY_LABEL[artifact.visibility]],
          ["创建者", authorName(detail, artifact.createdById)],
          ["链接", url],
          ["评论", detail.comments.length > 0 ? `${detail.comments.length} 条` : "还没有"],
        ]),
      ),
    );
    out();
    out("版本");
    out(
      indent(
        renderTable(
          [{ title: "版本" }, { title: "时间" }, { title: "发布者" }, { title: "来源" }, { title: "说明" }],
          artifact.versions.map((item) => [
            `v${item.number}`,
            formatTime(item.createdAt),
            clip(authorName(detail, item.authorId), 12),
            item.source === "web" ? "网页" : item.source.toUpperCase(),
            clip(item.message || "—", 40),
          ]),
        ),
      ),
    );
    out();
    out(`v${version.number} 的文件`);
    out(
      indent(
        renderTable(
          [{ title: "路径" }, { title: "大小", align: "right" }, { title: "类型" }],
          version.files.map((item) => [`${item.path}${item.path === version.mainPath ? "（主文件）" : ""}`, formatBytes(item.size), item.kind]),
        ),
      ),
    );
    const latest = artifact.versions[artifact.versions.length - 1];
    if (version.number !== latest.number) {
      out();
      out(`这是一个旧版本，最新的已经是 v${latest.number}。看最新的：artkeep get ${artifact.id}`);
    }
  });
}
