/* 把一个版本的全部文件流式打成 ZIP 包发出去：按文件顺序逐个打开，不把整包读进内存。 */

import type { ReadStream } from "node:fs";
import { Readable, type PassThrough } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import yazl from "yazl";
import { ApiError } from "@artkeep/contract";
import type { ArtifactRow, FileRow, VersionRow } from "../db/schema.ts";
import type { AppContext } from "../core/context.ts";

/** 已经是压缩格式的常见后缀，打进 ZIP 时直接存储，省去无意义的重复压缩 */
const INCOMPRESSIBLE_KINDS = new Set(["pdf", "docx", "xlsx", "pptx", "audio", "video"]);
const COMPRESSIBLE_IMAGES = new Set(["image/svg+xml", "image/bmp"]);
const INCOMPRESSIBLE_EXTS = new Set([
  "zip",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "zst",
  "br",
  "woff",
  "woff2",
  "jar",
  "apk",
  "dmg",
  "whl",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
]);

export interface ArchiveTarget {
  artifact: Pick<ArtifactRow, "id" | "title">;
  version: Pick<VersionRow, "number" | "createdAt">;
  files: FileRow[];
}

export interface ArchiveResponseOptions {
  /** 仅校验权限和文件存在性，不实际打包输出 */
  head?: boolean;
}

function shouldCompress(file: Pick<FileRow, "kind" | "contentType" | "path">): boolean {
  if (INCOMPRESSIBLE_KINDS.has(file.kind)) return false;
  if (file.kind === "image") return COMPRESSIBLE_IMAGES.has(file.contentType);
  const base = (file.path.split("/").pop() ?? file.path).toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot > 0 && INCOMPRESSIBLE_EXTS.has(base.slice(dot + 1))) return false;
  return true;
}

/** 从工件标题清洗出适合做压缩包名和顶层目录名的基础名称 */
export function archiveBaseName(artifact: Pick<ArtifactRow, "id" | "title">, versionNumber: number): { utf8: string; ascii: string } {
  const cleaned = artifact.title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 60)
    .replace(/[.\s]+$/g, "");
  const safeTitle = cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : artifact.id;
  const utf8 = `${safeTitle}-v${versionNumber}`;

  const asciiTitle = safeTitle
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._\s]+|[._\s]+$/g, "");
  const ascii = asciiTitle ? `${asciiTitle}-v${versionNumber}` : `${artifact.id}-v${versionNumber}`;
  return { utf8, ascii };
}

export function archiveResponse(
  ctx: AppContext,
  target: ArchiveTarget,
  options: ArchiveResponseOptions,
  request: Request,
): Response {
  if (target.files.length === 0) {
    throw new ApiError(404, "这个版本没有文件可以下载", "empty");
  }

  // 开始流式输出前先核对磁盘上的文件都在，避免下到一半才缺文件产出损坏的压缩包
  for (const file of target.files) {
    const location = { artifactId: file.artifactId, versionNumber: file.versionNumber, path: file.path };
    try {
      ctx.storage.size(location);
    } catch {
      throw new ApiError(404, "文件内容找不到，可能已经从磁盘上被移走了", "not_found");
    }
  }

  const { utf8, ascii } = archiveBaseName(target.artifact, target.version.number);
  const headers = new Headers({
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${ascii}.zip"; filename*=UTF-8''${encodeURIComponent(`${utf8}.zip`)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });

  if (options.head) return new Response(null, { status: 200, headers });

  const zipfile = new yazl.ZipFile();
  const output = zipfile.outputStream as PassThrough;
  const mtime = new Date(target.version.createdAt);

  let currentStream: ReadStream | null = null;
  let aborted = false;
  let finished = false;

  const stop = () => {
    if (aborted) return;
    aborted = true;
    currentStream?.destroy();
    currentStream = null;
    if (!output.destroyed) output.destroy();
  };

  output.once("end", () => {
    finished = true;
  });
  output.once("close", () => {
    if (!finished) stop();
  });
  zipfile.on("error", (err) => {
    aborted = true;
    currentStream?.destroy();
    currentStream = null;
    if (!output.destroyed) output.destroy(err);
  });
  request.signal.addEventListener("abort", stop, { once: true });

  for (const file of target.files) {
    const location = { artifactId: file.artifactId, versionNumber: file.versionNumber, path: file.path };
    zipfile.addReadStreamLazy(
      `${utf8}/${file.path}`,
      { mtime, compress: shouldCompress(file) },
      (cb) => {
        if (aborted) return;
        try {
          const stream = ctx.storage.open(location);
          currentStream = stream;
          stream.once("close", () => {
            if (currentStream === stream) currentStream = null;
          });
          stream.once("error", (err) => {
            if (aborted) return;
            zipfile.emit("error", err);
          });
          cb(null, stream);
        } catch (err) {
          cb(err, undefined as never);
        }
      },
    );
  }
  zipfile.end();

  return new Response(Readable.toWeb(output) as ReadableStream<Uint8Array>, { status: 200, headers });
}
