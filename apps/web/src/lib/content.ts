/* 文件内容。每份内容都有一个地址（contentUrl）：图片、音视频和 PDF 交给浏览器或预览库按地址去取；
   文本、网页、Word 和表格先取回来（loadContent），整理成预览器要的形状。 */

import { ApiError } from "@artkeep/contract";
import type { ArtifactFile, FileKind } from "./types";
import { setSession } from "./session";

/** 走公开分享链接时带上它：取内容不用每次都传口令 */
export interface SharedAccess {
  token: string;
  /** 打开分享时服务端发的凭证，有效期最长 12 小时 */
  accessKey: string;
}

/** 签名 HTML 预览凭证的请求目标 */
export type PreviewTarget =
  | { kind: "member"; artifactId: string; versionNumber: number }
  | { kind: "shared"; access: SharedAccess };

/** 拼出签名沙箱预览地址，路径按段编码以保留目录结构 */
export function previewFileUrl(token: string, filePath: string): string {
  const encodedPath = filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/api/preview/${encodeURIComponent(token)}/${encodedPath}`;
}

export async function fetchPreviewToken(target: PreviewTarget, signal?: AbortSignal): Promise<{ token: string; expiresAt: number }> {
  const url =
    target.kind === "member"
      ? `/api/artifacts/${encodeURIComponent(target.artifactId)}/versions/${target.versionNumber}/preview-token`
      : `/api/shared/${encodeURIComponent(target.access.token)}/preview-token?k=${encodeURIComponent(target.access.accessKey)}`;
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (cause) {
    if (isAbort(cause)) throw cause;
    throw new ApiError(0, "预览凭证没有取到，请检查网络后重试", "offline");
  }
  if (response.status === 401 && target.kind === "member") setSession(null);
  if (!response.ok) {
    let body: { error?: { code?: string; message?: string } } | null = null;
    try {
      body = await response.json();
    } catch {
      // 忽略
    }
    throw new ApiError(response.status, body?.error?.message ?? "预览凭证没有取到", body?.error?.code ?? "error");
  }
  return (await response.json()) as { token: string; expiresAt: number };
}

/** 取文件内容的地址。登录后的页面靠 Cookie；分享页带上凭证 */
export function contentUrl(file: Pick<ArtifactFile, "contentId">, access?: SharedAccess, options: { download?: boolean } = {}): string {
  const id = encodeURIComponent(file.contentId ?? "");
  const params = new URLSearchParams();
  if (options.download) params.set("download", "1");
  if (access) params.set("k", access.accessKey);
  const suffix = params.toString();
  const base = access ? `/api/shared/${encodeURIComponent(access.token)}/files/${id}/content` : `/api/files/${id}/content`;
  return suffix ? `${base}?${suffix}` : base;
}

/** 整版打包下载的请求目标 */
export type ArchiveTarget =
  | { kind: "member"; artifactId: string; versionNumber: number }
  | { kind: "shared"; access: SharedAccess };

/** 整版 ZIP 打包下载的地址。成员靠 Cookie，分享页带上取内容凭证 */
export function archiveUrl(target: ArchiveTarget): string {
  if (target.kind === "member") {
    return `/api/artifacts/${encodeURIComponent(target.artifactId)}/versions/${target.versionNumber}/archive`;
  }
  const params = new URLSearchParams({ k: target.access.accessKey });
  return `/api/shared/${encodeURIComponent(target.access.token)}/archive?${params.toString()}`;
}

/* ---------- 预览器要的内容形状 ---------- */

/** 单元格：字面量，或者带公式的单元格（f 是公式，v 是算出来的值；没存结果时 v 是空串） */
export type Cell = string | number | boolean | null | { f: string; v: string | number | boolean };

export interface Sheet {
  name: string;
  /** rows[r][c]，允许参差不齐 */
  rows: Cell[][];
  /** 列宽，单位是「字符数」，按列号对齐，未设置列宽的列为 undefined */
  widths?: (number | undefined)[];
}

/** 表格预览只画这么多行列，再大的表交给下载 */
export const SHEET_PREVIEW_ROWS = 3000;
export const SHEET_PREVIEW_COLS = 256;

/** Word 的解析和排版要用同一组选项 */
export const DOCX_OPTIONS = { className: "docx", inWrapper: true, breakPages: true } as const;

/** 取回来之后交给预览器的内容 */
export type FileContent =
  | { kind: "text"; text: string }
  | { kind: "sheet"; sheets: Sheet[]; truncated: boolean }
  /** 解析好的 Word 文档，交给渲染库排版 */
  | { kind: "docx"; document: unknown };

const MB = 1024 * 1024;

/** 这些类型要先取回来解析才能预览，值是做在线预览的大小上限（再大的解析起来太占内存，不如下载） */
const PARSED_LIMIT: Partial<Record<FileKind, number>> = {
  markdown: 1.5 * MB,
  json: 1.5 * MB,
  text: 1.5 * MB,
  code: 1.5 * MB,
  csv: 8 * MB,
  xlsx: 30 * MB,
  docx: 50 * MB,
};

/** 这类文件要不要先取回来才能预览 */
export function needsLoading(kind: FileKind): boolean {
  return PARSED_LIMIT[kind] !== undefined;
}

/** 因为太大，不做在线预览 */
export function isTooLargeToPreview(file: Pick<ArtifactFile, "kind" | "size">): boolean {
  const limit = PARSED_LIMIT[file.kind];
  return limit !== undefined && file.size > limit;
}

const isAbort = (cause: unknown): boolean => cause instanceof DOMException && cause.name === "AbortError";

async function fetchContent(file: ArtifactFile, access: SharedAccess | undefined, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(contentUrl(file, access), { signal });
  } catch (cause) {
    if (isAbort(cause)) throw cause;
    throw new ApiError(0, "内容没有取到，请检查网络后重试", "offline");
  }
  if (response.status === 401) setSession(null);
  if (!response.ok) {
    let body: { error?: { code?: string; message?: string } } | null = null;
    try {
      body = await response.json();
    } catch {
      // 没有可读的 JSON 就用默认提示
    }
    throw new ApiError(response.status, body?.error?.message ?? "内容没有取到", body?.error?.code ?? "error");
  }
  return response;
}

/** 文件解析不了（损坏了，或者后缀和实际格式对不上）。重试没有用，预览器按这个错误码直接说明情况 */
function unreadable(cause: unknown): ApiError {
  if (cause instanceof ApiError) return cause;
  return new ApiError(422, "文件解析不了", "unreadable");
}

/** 取回一个文件的内容。不用取（或者太大不解析）的类型返回 null，预览器直接用 contentUrl 或签名预览通道 */
export async function loadContent(file: ArtifactFile, access?: SharedAccess, signal?: AbortSignal): Promise<FileContent | null> {
  if (!file.contentId || !needsLoading(file.kind) || isTooLargeToPreview(file)) return null;

  if (file.kind === "xlsx") {
    const buffer = await (await fetchContent(file, access, signal)).arrayBuffer();
    // 表格解析库不小，打开表格文件时才加载
    const { parseWorkbook } = await import("./sheet-parse");
    try {
      const { sheets, truncated } = parseWorkbook(buffer);
      return { kind: "sheet", sheets, truncated };
    } catch (cause) {
      throw unreadable(cause);
    }
  }

  if (file.kind === "docx") {
    const blob = await (await fetchContent(file, access, signal)).blob();
    // Word 渲染库不小，打开 Word 文件时才加载
    const { parseAsync } = await import("docx-preview");
    try {
      return { kind: "docx", document: await parseAsync(blob, DOCX_OPTIONS) };
    } catch (cause) {
      throw unreadable(cause);
    }
  }

  const text = await (await fetchContent(file, access, signal)).text();
  return { kind: "text", text };
}

/** 在新窗口里打开沙箱预览地址：服务端强制下发 CSP: sandbox，碰不到本应用的源和登录态 */
export function openHtmlInNewWindow(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}
