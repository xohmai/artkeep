/* 打包好的网页（单页应用）。同一个进程顺手提供：有对应的文件就发文件，其它路径都回 index.html，交给前端路由。 */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import type { Context } from "hono";
import type { AppEnv } from "./request.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};

const notFound = () => new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** 文件的大小；不存在或者是目录时返回 null */
async function fileSize(path: string): Promise<number | null> {
  return stat(path)
    .then((info) => (info.isFile() ? info.size : null))
    .catch(() => null);
}

export async function serveWeb(c: Context<AppEnv>, root: string): Promise<Response> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(c.req.url).pathname);
  } catch {
    return notFound();
  }
  // 解出来的路径必须还在网页目录里
  const asked = resolve(root, `.${pathname}`);
  if (asked !== root && !asked.startsWith(root + sep)) return notFound();
  const askedSize = await fileSize(asked);
  if (askedSize === null && extname(pathname) !== "") return notFound();
  // 找不到对应的文件就回入口文件，交给前端路由
  const isEntry = askedSize === null;
  const size = isEntry ? await fileSize(resolve(root, "index.html")) : askedSize;
  if (size === null) {
    return new Response("网页还没有构建。在仓库根目录运行 pnpm --filter @artkeep/web build", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const target = isEntry ? resolve(root, "index.html") : asked;
  // 构建产物带内容哈希，可以长期缓存；入口文件每次都要重新确认
  const immutable = !isEntry && pathname.startsWith("/assets/");
  const headers = new Headers({
    "Content-Type": TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": String(size),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": isEntry ? "no-cache" : immutable ? "public, max-age=31536000, immutable" : "public, max-age=3600",
  });
  if (isEntry) {
    headers.set("Referrer-Policy", "same-origin");
    headers.set("X-Frame-Options", "DENY");
  }
  return new Response(Readable.toWeb(createReadStream(target)) as ReadableStream<Uint8Array>, { headers });
}
