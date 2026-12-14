/* 把文件内容作为响应发出去：支持断点续传，危险的内容类型不让人直接当网页打开。 */

import { basename } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { ApiError, isActiveContent, responseContentType } from "@artkeep/contract";
import type { FileRow } from "../db/schema.ts";
import type { AppContext } from "../core/context.ts";

const CACHE_MEMBER = "private, max-age=31536000, immutable";
const CACHE_SHARED = "private, max-age=3600";

export interface FileResponseOptions {
  /** 当作附件下载 */
  download?: boolean;
  /** 走的是公开分享链接 */
  shared?: boolean;
}

type ByteRange = { start: number; end: number };

/** 只认单段的 bytes=a-b。多段的或者写法不对的不理，发完整的文件 */
function parseRange(header: string | null, size: number): ByteRange | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startText, endText] = match;
  if (startText === "") {
    // 只要末尾多少字节
    const suffix = Number(endText);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(startText);
  if (!Number.isSafeInteger(start) || start >= size) return "unsatisfiable";
  const end = endText === "" ? size - 1 : Math.min(Number(endText), size - 1);
  if (!Number.isSafeInteger(end) || end < start) return null;
  return { start, end };
}

export function fileResponse(ctx: AppContext, file: FileRow, options: FileResponseOptions, request: Request): Response {
  const location = { artifactId: file.artifactId, versionNumber: file.versionNumber, path: file.path };
  let size: number;
  try {
    size = ctx.storage.size(location);
  } catch {
    throw new ApiError(404, "文件内容找不到，可能已经从磁盘上被移走了", "not_found");
  }
  const etag = `"${file.sha256}"`;
  const headers = new Headers({
    "Content-Type": responseContentType(file.contentType),
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": options.shared ? CACHE_SHARED : CACHE_MEMBER,
    ETag: etag,
  });
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });

  // 网页、SVG、XML 里能带脚本。直接打开这个地址时只让下载，免得在应用的源上执行、碰到登录态。
  // 网页端是先取回内容再放进沙箱显示的，不受影响
  const active = isActiveContent(file.contentType);
  if (active) headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
  if (options.download || active) {
    const name = basename(file.path);
    const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
    headers.set("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }

  const range = parseRange(request.headers.get("range"), size);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  let status = 200;
  let stream: Readable;
  if (range) {
    status = 206;
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    headers.set("Content-Length", String(range.end - range.start + 1));
    stream = ctx.storage.open(location, range);
  } else {
    headers.set("Content-Length", String(size));
    stream = ctx.storage.open(location);
  }
  // 对方中途不下了就关掉文件
  request.signal.addEventListener("abort", () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers });
}
