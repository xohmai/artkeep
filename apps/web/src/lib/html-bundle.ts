/* 多文件 HTML 工件预览的资源内联：
   HTML 预览跑在 sandbox="" 的 srcdoc iframe（不透明源）里，浏览器无法按相对路径去取同版本里的 CSS、图片或脚本，
   也不能带着登录 Cookie 访问应用接口。由外层页面先按同版本文件清单把被引用的相对资源取回来，
   CSS 展开成 <style>、脚本内联进 <script>、图片和字体转成 data: URL，既保留完整的沙箱隔离，又让多文件网页正常显示。 */

import type { ArtifactFile } from "./types";

const MAX_INLINE_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_INLINE_BYTES = 20 * 1024 * 1024;

const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const CSS_IMPORT_RE = /@import\s+(?:url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)|"([^"]+)"|'([^']+)')([^;]*);/gi;
const CSS_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi;

export interface ResourceLoader {
  loadText(file: ArtifactFile): Promise<string | null>;
  loadBytes(file: ArtifactFile): Promise<{ bytes: Uint8Array; contentType: string } | null>;
}

/** 把 HTML / CSS 里的相对引用解析成版本内的 POSIX 路径；外链、data:、锚点或越界路径返回 null */
export function resolveRelativePath(baseFilePath: string, rawRef: string): string | null {
  const trimmed = rawRef.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//") || HAS_SCHEME.test(trimmed)) return null;
  const withoutHash = trimmed.split("#", 1)[0];
  const withoutQuery = withoutHash.split("?", 1)[0];
  if (!withoutQuery) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    decoded = withoutQuery;
  }

  const normalized = decoded.replace(/\\/g, "/");
  const fromRoot = normalized.startsWith("/");
  const baseParts = fromRoot ? [] : baseFilePath.replace(/\\/g, "/").split("/").slice(0, -1).filter(Boolean);
  const stack = [...baseParts];

  for (const part of normalized.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.length > 0 ? stack.join("/") : null;
}

function buildFileIndex(files: ArtifactFile[]) {
  const exact = new Map<string, ArtifactFile>();
  const lower = new Map<string, ArtifactFile>();
  for (const file of files) {
    const key = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
    exact.set(key, file);
    const lc = key.toLowerCase();
    if (!lower.has(lc)) lower.set(lc, file);
  }
  return {
    find(baseFilePath: string, rawRef: string): ArtifactFile | undefined {
      const target = resolveRelativePath(baseFilePath, rawRef);
      if (!target) return undefined;
      return exact.get(target) ?? lower.get(target.toLowerCase());
    },
  };
}

/** 分块转 base64，避免大文件展开参数时触发调用栈溢出 */
export function bytesToDataUrl(bytes: Uint8Array, contentType: string): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  const mime = contentType.split(";", 1)[0].trim() || "application/octet-stream";
  return `data:${mime};base64,${btoa(parts.join(""))}`;
}

async function replaceAsync(text: string, regex: RegExp, replacer: (match: RegExpExecArray) => Promise<string>): Promise<string> {
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  const segments: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    segments.push(text.slice(lastIndex, match.index));
    segments.push(await replacer(match));
    lastIndex = match.index + match[0].length;
    if (match[0].length === 0) re.lastIndex++;
  }
  segments.push(text.slice(lastIndex));
  return segments.join("");
}

interface BundleContext {
  find: (baseFilePath: string, rawRef: string) => ArtifactFile | undefined;
  readText: (file: ArtifactFile) => Promise<string | null>;
  readDataUrl: (file: ArtifactFile) => Promise<string | null>;
}

/** 重写 CSS 里的 @import 和 url(...)，路径始终相对于当前样式表所在位置 */
export async function rewriteCssResources(
  css: string,
  cssPath: string,
  ctx: BundleContext,
  visited: Set<string> = new Set(),
): Promise<string> {
  const withImports = await replaceAsync(css, CSS_IMPORT_RE, async (match) => {
    const rawRef = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "";
    const media = (match[6] ?? "").trim();
    const target = ctx.find(cssPath, rawRef);
    if (!target || visited.has(target.path)) return match[0];
    const importedText = await ctx.readText(target);
    if (importedText === null) return match[0];
    const nextVisited = new Set(visited);
    nextVisited.add(target.path);
    const rewritten = await rewriteCssResources(importedText, target.path, ctx, nextVisited);
    return media ? `@media ${media} {\n${rewritten}\n}` : rewritten;
  });

  return replaceAsync(withImports, CSS_URL_RE, async (match) => {
    const rawRef = match[1] ?? match[2] ?? match[3] ?? "";
    const target = ctx.find(cssPath, rawRef);
    if (!target) return match[0];
    const dataUrl = await ctx.readDataUrl(target);
    return dataUrl ? `url("${dataUrl}")` : match[0];
  });
}

async function rewriteSrcset(srcset: string, basePath: string, ctx: BundleContext): Promise<string> {
  const parts = srcset.split(",");
  const rewritten = await Promise.all(
    parts.map(async (entry) => {
      const trimmed = entry.trim();
      if (!trimmed) return entry;
      const spaceIdx = trimmed.search(/\s/);
      const rawUrl = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
      const descriptor = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx);
      const target = ctx.find(basePath, rawUrl);
      if (!target) return trimmed;
      const dataUrl = await ctx.readDataUrl(target);
      return dataUrl ? `${dataUrl}${descriptor}` : trimmed;
    }),
  );
  return rewritten.join(", ");
}

function serializeDoctype(doc: Document): string {
  const dt = doc.doctype;
  if (!dt) return "";
  let out = `<!DOCTYPE ${dt.name}`;
  if (dt.publicId) out += ` PUBLIC "${dt.publicId}"`;
  if (dt.systemId) out += dt.publicId ? ` "${dt.systemId}"` : ` SYSTEM "${dt.systemId}"`;
  return `${out}>\n`;
}

/** 把 HTML 中引用的同版本相对资源内联进文档，便于在沙箱 iframe 或新窗口中完整渲染 */
export async function bundleHtmlResources(
  html: string,
  htmlFile: ArtifactFile,
  files: ArtifactFile[],
  loader: ResourceLoader,
): Promise<string> {
  if (files.length <= 1 || typeof DOMParser === "undefined") return html;

  const index = buildFileIndex(files);
  const textCache = new Map<string, Promise<string | null>>();
  const dataUrlCache = new Map<string, Promise<string | null>>();
  let totalBytes = 0;

  const canInline = (file: ArtifactFile): boolean => {
    if (!file.contentId) return false;
    if (file.size > MAX_INLINE_FILE_BYTES) return false;
    if (totalBytes + file.size > MAX_TOTAL_INLINE_BYTES) return false;
    totalBytes += file.size;
    return true;
  };

  const ctx: BundleContext = {
    find: index.find,
    readText(file) {
      const key = file.contentId ?? file.path;
      let pending = textCache.get(key);
      if (!pending) {
        pending = canInline(file) ? loader.loadText(file).catch(() => null) : Promise.resolve(null);
        textCache.set(key, pending);
      }
      return pending;
    },
    readDataUrl(file) {
      const key = file.contentId ?? file.path;
      let pending = dataUrlCache.get(key);
      if (!pending) {
        pending = canInline(file)
          ? loader
              .loadBytes(file)
              .then((res) => (res ? bytesToDataUrl(res.bytes, res.contentType || file.contentType) : null))
              .catch(() => null)
          : Promise.resolve(null);
        dataUrlCache.set(key, pending);
      }
      return pending;
    },
  };

  const doc = new DOMParser().parseFromString(html, "text/html");
  let basePath = htmlFile.path;
  const baseEl = doc.querySelector("base[href]");
  if (baseEl) {
    const baseHref = baseEl.getAttribute("href") ?? "";
    const resolvedBase = resolveRelativePath(htmlFile.path, baseHref.endsWith("/") ? `${baseHref}_` : baseHref);
    if (resolvedBase) {
      basePath = baseHref.endsWith("/") ? resolvedBase : `${resolvedBase}/_`;
      baseEl.remove();
    }
  }

  const tasks: Promise<void>[] = [];

  // 1. <link rel="stylesheet"> 和图标
  for (const link of Array.from(doc.querySelectorAll("link[href]"))) {
    const href = link.getAttribute("href");
    if (!href) continue;
    const rels = (link.getAttribute("rel") ?? "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const target = ctx.find(basePath, href);
    if (!target) continue;

    if (rels.includes("stylesheet")) {
      tasks.push(
        (async () => {
          const css = await ctx.readText(target);
          if (css === null) return;
          const rewritten = await rewriteCssResources(css, target.path, ctx, new Set([target.path]));
          const style = doc.createElement("style");
          const media = link.getAttribute("media");
          if (media) style.setAttribute("media", media);
          style.textContent = rewritten.replace(/<\/style/gi, "<\\/style");
          link.replaceWith(style);
        })(),
      );
    } else if (rels.includes("icon") || rels.includes("apple-touch-icon")) {
      tasks.push(
        (async () => {
          const dataUrl = await ctx.readDataUrl(target);
          if (dataUrl) link.setAttribute("href", dataUrl);
        })(),
      );
    }
  }

  // 2. 外部脚本：内联以便在「新窗口打开」的沙箱里也能运行（页内预览的 sandbox="" 仍禁用脚本）
  for (const script of Array.from(doc.querySelectorAll("script[src]"))) {
    const src = script.getAttribute("src");
    if (!src) continue;
    const target = ctx.find(basePath, src);
    if (!target) continue;
    tasks.push(
      (async () => {
        const js = await ctx.readText(target);
        if (js === null) return;
        script.removeAttribute("src");
        script.removeAttribute("integrity");
        script.textContent = js.replace(/<\/script/gi, "<\\/script");
      })(),
    );
  }

  // 3. 内联 <style> 块里的相对 url(...) 与 @import
  for (const style of Array.from(doc.querySelectorAll("style"))) {
    const css = style.textContent ?? "";
    if (!css.includes("url(") && !/@import/i.test(css)) continue;
    tasks.push(
      (async () => {
        const rewritten = await rewriteCssResources(css, basePath, ctx, new Set([htmlFile.path]));
        style.textContent = rewritten.replace(/<\/style/gi, "<\\/style");
      })(),
    );
  }

  // 4. 元素内联 style 属性里的 url(...)
  for (const el of Array.from(doc.querySelectorAll("[style]"))) {
    const inlineStyle = el.getAttribute("style");
    if (!inlineStyle || !inlineStyle.includes("url(")) continue;
    tasks.push(
      (async () => {
        const rewritten = await rewriteCssResources(inlineStyle, basePath, ctx, new Set([htmlFile.path]));
        el.setAttribute("style", rewritten);
      })(),
    );
  }

  // 5. 图片、媒体、SVG image 等 src / poster / srcset / href
  const srcElements = doc.querySelectorAll("img[src], input[src], source[src], audio[src], video[src], embed[src], track[src]");
  for (const el of Array.from(srcElements)) {
    const src = el.getAttribute("src");
    if (!src) continue;
    const target = ctx.find(basePath, src);
    if (!target) continue;
    tasks.push(
      (async () => {
        const dataUrl = await ctx.readDataUrl(target);
        if (dataUrl) el.setAttribute("src", dataUrl);
      })(),
    );
  }

  for (const video of Array.from(doc.querySelectorAll("video[poster]"))) {
    const poster = video.getAttribute("poster");
    if (!poster) continue;
    const target = ctx.find(basePath, poster);
    if (!target) continue;
    tasks.push(
      (async () => {
        const dataUrl = await ctx.readDataUrl(target);
        if (dataUrl) video.setAttribute("poster", dataUrl);
      })(),
    );
  }

  for (const el of Array.from(doc.querySelectorAll("img[srcset], source[srcset]"))) {
    const srcset = el.getAttribute("srcset");
    if (!srcset) continue;
    tasks.push(
      (async () => {
        el.setAttribute("srcset", await rewriteSrcset(srcset, basePath, ctx));
      })(),
    );
  }

  for (const img of Array.from(doc.querySelectorAll("image[href], image[xlink\\:href]"))) {
    const attr = img.hasAttribute("href") ? "href" : "xlink:href";
    const href = img.getAttribute(attr);
    if (!href) continue;
    const target = ctx.find(basePath, href);
    if (!target) continue;
    tasks.push(
      (async () => {
        const dataUrl = await ctx.readDataUrl(target);
        if (dataUrl) img.setAttribute(attr, dataUrl);
      })(),
    );
  }

  if (tasks.length === 0) return html;
  await Promise.all(tasks);
  return `${serializeDoctype(doc)}${doc.documentElement.outerHTML}`;
}
