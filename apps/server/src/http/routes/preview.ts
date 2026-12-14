/* 签名沙箱预览通道：按真实相对路径提供同版本的 HTML、CSS、ES Module、图片和字体。
   所有 HTML 响应均强制携带 CSP: sandbox（不含 allow-same-origin），无论嵌在 iframe 还是新标签打开都运行在不透明源中。 */

import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { Hono } from "hono";
import { ApiError, contentTypeOf, responseContentType } from "@artkeep/contract";
import type { FileRow } from "../../db/schema.ts";
import type { AppContext } from "../../core/context.ts";
import { resolvePreviewFile, resolvePreviewVersion } from "../../core/preview.ts";
import type { AppEnv } from "../request.ts";

const MAX_REWRITE_BYTES = 5 * 1024 * 1024;
const PREVIEW_CSP = "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; frame-ancestors 'self'";

const HTML_ROOT_ATTR_RE = /(\b(?:src|href|poster|action)\s*=\s*)(?:"(\/[^"]*)"|'(\/[^']*)')/gi;
const CSS_ROOT_URL_RE = /url\(\s*(?:"(\/[^"]*)"|'(\/[^']*)'|(\/[^)"'\s]+))\s*\)/gi;
const CSS_ROOT_IMPORT_RE = /(@import\s+)(?:"(\/[^"]*)"|'(\/[^']*)')/gi;

function buildPathLookup(versionFiles: FileRow[]): { has: (candidate: string) => boolean; list: string[] } {
  const exact = new Set<string>();
  const lower = new Set<string>();
  const list: string[] = [];
  for (const file of versionFiles) {
    exact.add(file.path);
    lower.add(file.path.toLowerCase());
    list.push(file.path);
  }
  return {
    list,
    has(candidate: string): boolean {
      const stripped = candidate.split("#", 1)[0].split("?", 1)[0].replace(/^\/+/, "");
      if (!stripped) return false;
      let decoded = stripped;
      try {
        decoded = decodeURIComponent(stripped);
      } catch {
        // 保留原样继续匹配
      }
      return exact.has(stripped) || exact.has(decoded) || lower.has(decoded.toLowerCase());
    },
  };
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** 注入沙箱兼容层：
    1. 不透明源下 localStorage / sessionStorage 不可用时，提供内存版兜底，避免 SPA 报错崩溃；
    2. 安全包裹 history.pushState / replaceState，避免不透明源抛 SecurityError 触发路由无限跳走；
    3. 运行时把动态创建的根路径资源（如 Vite 懒加载的 /assets/*.css）映射到当前预览前缀。 */
function buildSandboxShim(prefix: string, fileList: string[]): string {
  const prefixJson = safeJsonForScript(prefix);
  const filesJson = safeJsonForScript(fileList);
  return `<script>(function(){
var P=${prefixJson};
var F=new Set(${filesJson});
var FL=new Set(${filesJson}.map(function(x){return x.toLowerCase();}));
function memStorage(){var m=Object.create(null);return{get length(){return Object.keys(m).length;},key:function(i){return Object.keys(m)[i]||null;},getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);}};}
["localStorage","sessionStorage"].forEach(function(n){try{var s=window[n];s.getItem("__ak__");}catch(e){try{Object.defineProperty(window,n,{value:memStorage(),configurable:true});}catch(_){}}});
["pushState","replaceState"].forEach(function(m){var orig=history[m];if(typeof orig==="function"){history[m]=function(){try{return orig.apply(this,arguments);}catch(e){return undefined;}};}});
function mapUrl(u){if(typeof u!=="string"||u.length<2||u[0]!=="/"||u[1]==="/"||u.indexOf(P)===0)return u;var clean=u.split("#",1)[0].split("?",1)[0].slice(1);var dec=clean;try{dec=decodeURIComponent(clean);}catch(_){}if(F.has(clean)||F.has(dec)||FL.has(dec.toLowerCase()))return P+u.slice(1);return u;}
var origSetAttr=Element.prototype.setAttribute;
Element.prototype.setAttribute=function(k,v){if(typeof k==="string"){var kl=k.toLowerCase();if((kl==="src"||kl==="href"||kl==="poster")&&typeof v==="string")v=mapUrl(v);}return origSetAttr.call(this,k,v);};
[[HTMLLinkElement,"href"],[HTMLScriptElement,"src"],[HTMLImageElement,"src"],[HTMLSourceElement,"src"],[HTMLMediaElement,"src"]].forEach(function(pair){var proto=pair[0]&&pair[0].prototype,prop=pair[1];if(!proto)return;var desc=Object.getOwnPropertyDescriptor(proto,prop);if(!desc||!desc.set)return;Object.defineProperty(proto,prop,{configurable:true,enumerable:desc.enumerable,get:desc.get,set:function(v){return desc.set.call(this,mapUrl(v));}});});
})();</script>`;
}

/** 改写 HTML 里的根路径资源引用并注入沙箱兼容层 */
export function rewritePreviewHtml(html: string, prefix: string, versionFiles: FileRow[]): string {
  const lookup = buildPathLookup(versionFiles);
  const rewritten = html.replace(HTML_ROOT_ATTR_RE, (full, attrPrefix: string, dq?: string, sq?: string) => {
    const raw = dq ?? sq ?? "";
    if (!raw || raw.startsWith("//") || raw.startsWith(prefix) || !lookup.has(raw)) return full;
    const quote = dq !== undefined ? '"' : "'";
    return `${attrPrefix}${quote}${prefix}${raw.slice(1)}${quote}`;
  });
  const shim = buildSandboxShim(prefix, lookup.list);
  if (/<head(?:\s[^>]*)?>/i.test(rewritten)) {
    return rewritten.replace(/<head(?:\s[^>]*)?>/i, (tag) => `${tag}\n${shim}`);
  }
  if (/<html(?:\s[^>]*)?>/i.test(rewritten)) {
    return rewritten.replace(/<html(?:\s[^>]*)?>/i, (tag) => `${tag}\n${shim}`);
  }
  return `${shim}\n${rewritten}`;
}

/** 改写 CSS 里引用版本内文件的根路径 url(/...) 与 @import "/..." */
export function rewritePreviewCss(css: string, prefix: string, versionFiles: FileRow[]): string {
  const lookup = buildPathLookup(versionFiles);
  const withImports = css.replace(CSS_ROOT_IMPORT_RE, (full, head: string, dq?: string, sq?: string) => {
    const raw = dq ?? sq ?? "";
    if (!raw || raw.startsWith("//") || raw.startsWith(prefix) || !lookup.has(raw)) return full;
    const quote = dq !== undefined ? '"' : "'";
    return `${head}${quote}${prefix}${raw.slice(1)}${quote}`;
  });
  return withImports.replace(CSS_ROOT_URL_RE, (full, dq?: string, sq?: string, bare?: string) => {
    const raw = dq ?? sq ?? bare ?? "";
    if (!raw || raw.startsWith("//") || raw.startsWith(prefix) || !lookup.has(raw)) return full;
    return `url("${prefix}${raw.slice(1)}")`;
  });
}

function previewMime(file: FileRow): string {
  const type = file.contentType === "application/octet-stream" ? contentTypeOf(file.path) : file.contentType;
  return responseContentType(type);
}

async function readStorageUtf8(ctx: AppContext, file: FileRow): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of ctx.storage.open({ artifactId: file.artifactId, versionNumber: file.versionNumber, path: file.path })) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parsePreviewPath(requestUrl: string, token: string): string {
  const pathname = new URL(requestUrl).pathname;
  const marker = `/api/preview/${encodeURIComponent(token)}`;
  const rawMarker = `/api/preview/${token}`;
  const tail = pathname.startsWith(marker)
    ? pathname.slice(marker.length)
    : pathname.startsWith(rawMarker)
      ? pathname.slice(rawMarker.length)
      : "";
  const trimmed = tail.replace(/^\/+/, "");
  if (!trimmed) return "";
  return trimmed
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        throw new ApiError(400, "文件路径编码不对", "bad_path");
      }
    })
    .join("/");
}

export function previewRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.options("/preview/:token/*", () => {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Max-Age": "86400",
      },
    });
  });

  const handlePreview = async (c: { req: { param: (name: string) => string; url: string; raw: Request }; get: (key: "ctx") => AppContext }) => {
    const ctx = c.get("ctx");
    const token = c.req.param("token");
    const { version, files } = resolvePreviewVersion(ctx, token);
    const requested = parsePreviewPath(c.req.url, token) || version.mainPath;
    const file = resolvePreviewFile(files, requested);
    if (!file) throw new ApiError(404, "预览文件不存在", "not_found");

    const prefix = `/api/preview/${encodeURIComponent(token)}/`;
    const location = { artifactId: file.artifactId, versionNumber: file.versionNumber, path: file.path };
    let size: number;
    try {
      size = ctx.storage.size(location);
    } catch {
      throw new ApiError(404, "文件内容找不到，可能已经从磁盘上被移走了", "not_found");
    }

    const mime = previewMime(file);
    const isHtml = file.kind === "html" || mime.startsWith("text/html");
    const isCss = mime.startsWith("text/css") || file.path.toLowerCase().endsWith(".css");

    const headers = new Headers({
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Access-Control-Allow-Origin": "*",
      "X-Frame-Options": "SAMEORIGIN",
      "Cache-Control": isHtml ? "private, no-cache" : "private, max-age=3600",
    });
    if (isHtml) {
      headers.set("Content-Security-Policy", PREVIEW_CSP);
    }

    if (isHtml && size <= MAX_REWRITE_BYTES) {
      const html = rewritePreviewHtml(await readStorageUtf8(ctx, file), prefix, files);
      const bytes = Buffer.from(html, "utf8");
      headers.set("Content-Length", String(bytes.byteLength));
      return new Response(bytes, { status: 200, headers });
    }

    if (isCss && size <= MAX_REWRITE_BYTES) {
      const css = rewritePreviewCss(await readStorageUtf8(ctx, file), prefix, files);
      const bytes = Buffer.from(css, "utf8");
      headers.set("Content-Length", String(bytes.byteLength));
      return new Response(bytes, { status: 200, headers });
    }

    const etag = `"${file.sha256}"`;
    headers.set("ETag", etag);
    if (c.req.raw.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    headers.set("Content-Length", String(size));
    const stream = ctx.storage.open(location);
    c.req.raw.signal.addEventListener("abort", () => stream.destroy(), { once: true });
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 200, headers });
  };

  api.get("/preview/:token", (c) => handlePreview(c));
  api.get("/preview/:token/*", (c) => handlePreview(c));

  return api;
}
