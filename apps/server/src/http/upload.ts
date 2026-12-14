/* 收 multipart 上传。文件一边收一边写进暂存目录，同时算哈希、查大小、留一份开头给摘要用。
   超限的请求尽早掐断，暂存目录在入库成功或失败之后都会删掉。

   约定：一个名为 meta 的字段放发布信息（JSON），要排在所有文件前面；
        之后每个文件各占一个 part，part 的名字就是它在版本里的相对路径。 */

import busboy from "busboy";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Context } from "hono";
import { ApiError, contentTypeOf, formatBytes, isTextLike, kindOf } from "@artkeep/contract";
import type { Limits } from "@artkeep/contract/types";
import type { AppEnv } from "./request.ts";
import type { StagedFile } from "../core/artifacts.ts";
import { cleanRelativePath, unescapeFieldName } from "../lib/paths.ts";

const META_FIELD = "meta";
const MAX_META_BYTES = 64 * 1024;
/** 摘要只看文件开头这么多字节 */
const HEAD_BYTES = 4096;
/** multipart 的封装开销按这个数留余量 */
const MULTIPART_OVERHEAD = 16 * 1024 * 1024;

export interface ReceivedUpload {
  /** meta 字段解析出来的值，还没检查过字段 */
  meta: unknown;
  files: StagedFile[];
  /** 暂存目录；一个文件都没收到时是 null */
  dir: string | null;
}

export async function discardUpload(dir: string | null): Promise<void> {
  if (dir === null) return;
  await rm(dir, { recursive: true, force: true }).catch(() => {
    // 删不掉也不影响正确性，下次启动时会清空整个暂存目录
  });
}

export async function receiveUpload(c: Context<AppEnv>, limits: Limits): Promise<ReceivedUpload> {
  const contentType = c.req.header("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType)) {
    throw new ApiError(400, "上传要用 multipart/form-data", "bad_upload");
  }
  // 声明的长度已经明显超限的话，不用等收完
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > limits.maxVersionSize + MULTIPART_OVERHEAD) {
    throw new ApiError(413, `这个版本的文件总大小超过 ${formatBytes(limits.maxVersionSize)} 的上限`, "version_too_large");
  }
  const body = c.req.raw.body;
  if (!body) throw new ApiError(400, "上传内容是空的", "empty");
  const tempRoot = c.get("ctx").tempDir;
  await mkdir(tempRoot, { recursive: true });

  let dir: string | null = null;
  let meta: unknown = null;
  let totalSize = 0;
  let failure: unknown = null;
  let queue: Promise<void> = Promise.resolve();
  const files: StagedFile[] = [];
  const seen = new Set<string>();

  const bb = busboy({
    headers: { "content-type": contentType },
    // 头部里的字段名（也就是文件路径）默认按 latin1 解码，中文会变成乱码
    defParamCharset: "utf8",
    limits: { fields: 1, fieldSize: MAX_META_BYTES, fieldNameSize: 1100 },
  });
  const source = Readable.fromWeb(body as ReadableStream<Uint8Array>);

  /** 收一个文件：写进暂存目录，顺便记下大小、哈希和开头的内容 */
  const receiveFile = async (name: string, stream: Readable): Promise<void> => {
    // 前面已经出错了：把这个流排空就返回，真正的错误由外面统一抛
    if (failure !== null) {
      stream.resume();
      return;
    }
    if (meta === null) throw new ApiError(400, "meta 字段要排在所有文件前面", "bad_upload");
    if (files.length >= limits.maxFilesPerVersion) {
      throw new ApiError(413, `文件数量超过上限（每个版本最多 ${limits.maxFilesPerVersion} 个）`, "too_many_files");
    }
    const path = cleanRelativePath(unescapeFieldName(name));
    if (seen.has(path.toLowerCase())) throw new ApiError(400, `文件路径「${path}」重复了`, "bad_path");
    dir ??= await mkdtemp(join(tempRoot, "upload-"));
    const tempPath = join(dir, String(files.length));
    const kind = kindOf(path);
    const keepHead = isTextLike(kind) || kind === "html";
    const hash = createHash("sha256");
    const head: Buffer[] = [];
    let headBytes = 0;
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        totalSize += chunk.length;
        hash.update(chunk);
        if (keepHead && headBytes < HEAD_BYTES) {
          const take = chunk.subarray(0, HEAD_BYTES - headBytes);
          head.push(take);
          headBytes += take.length;
        }
        if (size > limits.maxFileSize) {
          callback(new ApiError(413, `「${path}」超过单个文件 ${formatBytes(limits.maxFileSize)} 的上限`, "file_too_large"));
        } else if (totalSize > limits.maxVersionSize) {
          callback(new ApiError(413, `这个版本的文件总大小超过 ${formatBytes(limits.maxVersionSize)} 的上限`, "version_too_large"));
        } else {
          callback(null, chunk);
        }
      },
    });
    await pipeline(stream, meter, createWriteStream(tempPath, { flags: "wx" }));
    seen.add(path.toLowerCase());
    files.push({
      path,
      tempPath,
      size,
      sha256: hash.digest("hex"),
      kind,
      contentType: contentTypeOf(path),
      head: keepHead ? Buffer.concat(head) : undefined,
    });
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const fail = (error: unknown) => {
        if (failure === null) failure = error;
        // 把真正的错误交给 busboy，它就不会再报一个「上传没发完」
        source.destroy();
        bb.destroy(failure instanceof Error ? failure : undefined);
      };
      const onAbort = () => fail(new ApiError(400, "上传被取消", "aborted"));
      c.req.raw.signal.addEventListener("abort", onAbort, { once: true });

      bb.on("field", (name, value) => {
        if (name !== META_FIELD) return;
        try {
          meta = JSON.parse(value);
        } catch {
          fail(new ApiError(400, "发布信息不是合法的 JSON", "bad_meta"));
        }
      });
      bb.on("file", (name, stream) => {
        // 这个流可能因为前面出了错而不会被消费。先挂一个空的错误处理，
        // 否则 busboy 销毁它时冒出的错误没人接，会变成整个进程的未捕获异常
        stream.on("error", () => {});
        // 排队按顺序处理，保证暂存文件的编号和收到的顺序一致
        queue = queue.then(() => receiveFile(name, stream)).catch(fail);
      });
      bb.on("fieldsLimit", () => fail(new ApiError(400, "上传里只能有一个 meta 字段", "bad_upload")));
      bb.on("error", fail);
      source.on("error", fail);
      bb.on("close", () => {
        c.req.raw.signal.removeEventListener("abort", onAbort);
        queue.then(
          () => (failure === null ? resolve() : reject(failure)),
          (error: unknown) => reject(error ?? new Error("上传失败")),
        );
      });
      source.pipe(bb);
    });
    if (meta === null) throw new ApiError(400, "缺少发布信息（meta 字段）", "bad_meta");
    return { meta, files, dir };
  } catch (error) {
    await discardUpload(dir);
    throw error;
  }
}
