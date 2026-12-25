/* Markdown 里引用的相对图片和文件链接解析：把同版本内的路径映射到 ArtifactFile，避免按浏览器地址误解析。 */

import type { ArtifactFile } from "./types";

const SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

/** 是否为外链、协议相对地址、纯锚点或带协议的特殊地址（这类引用原样交给浏览器/ReactMarkdown 处理） */
export function isExternalOrSpecialUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (value.startsWith("#") || value.startsWith("//")) return true;
  return SCHEME_RE.test(value);
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** 将 Markdown 中的相对路径或根路径按 baseFilePath 归一化为版本内 POSIX 路径；越界或非相对引用返回 null。 */
export function resolveRelativePath(
  baseFilePath: string,
  rawRef: string,
  options: { decode?: boolean } = {},
): string | null {
  const trimmed = rawRef.trim();
  if (!trimmed || isExternalOrSpecialUrl(trimmed)) return null;

  const pathPart = trimmed.split("#", 1)[0].split("?", 1)[0].replace(/\\/g, "/");
  if (!pathPart) return null;

  const decode = options.decode ?? true;
  const stack: string[] = [];
  if (!pathPart.startsWith("/")) {
    const normalizedBase = baseFilePath.replace(/\\/g, "/");
    const lastSlash = normalizedBase.lastIndexOf("/");
    if (lastSlash > 0) {
      for (const segment of normalizedBase.slice(0, lastSlash).split("/")) {
        if (segment && segment !== ".") stack.push(segment);
      }
    }
  }

  for (const rawSegment of pathPart.split("/")) {
    const segment = decode ? decodeSegment(rawSegment) : rawSegment;
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(segment);
    }
  }

  return stack.length > 0 ? stack.join("/") : null;
}

export interface ArtifactFileIndex {
  match(baseFilePath: string, rawRef: string): ArtifactFile | null;
}

/** 为某个版本的文件列表建立查找索引：精确匹配优先，大小写不敏感兜底。 */
export function createArtifactFileIndex(files: readonly ArtifactFile[]): ArtifactFileIndex {
  const exact = new Map<string, ArtifactFile>();
  const lower = new Map<string, ArtifactFile>();
  for (const file of files) {
    if (!exact.has(file.path)) exact.set(file.path, file);
    const key = file.path.toLowerCase();
    if (!lower.has(key)) lower.set(key, file);
  }

  return {
    match(baseFilePath: string, rawRef: string): ArtifactFile | null {
      const decoded = resolveRelativePath(baseFilePath, rawRef, { decode: true });
      const raw = resolveRelativePath(baseFilePath, rawRef, { decode: false });
      if (decoded !== null) {
        const hit = exact.get(decoded);
        if (hit) return hit;
      }
      if (raw !== null && raw !== decoded) {
        const hit = exact.get(raw);
        if (hit) return hit;
      }
      if (decoded !== null) {
        const hit = lower.get(decoded.toLowerCase());
        if (hit) return hit;
      }
      if (raw !== null && raw !== decoded) {
        const hit = lower.get(raw.toLowerCase());
        if (hit) return hit;
      }
      return null;
    },
  };
}

/** 构造成员详情页内指向某个版本文件的站内链接（供 Cmd/Ctrl+点击新标签打开）。 */
export function buildArtifactFileHref(artifactId: string, path: string, versionNumber?: number): string {
  const params = new URLSearchParams();
  if (versionNumber !== undefined) params.set("v", String(versionNumber));
  params.set("f", path);
  return `/a/${encodeURIComponent(artifactId)}?${params.toString()}`;
}
