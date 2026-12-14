/* 文件类别：按扩展名判定。网页、服务端、CLI 和 MCP 共用这一份，
   界面上用的中文名和颜色在 web 的 file-kind.ts 里。 */

import type { FileKind } from "./types.ts";

/** 每个类别认哪些扩展名（小写，不带点） */
export const KIND_EXTS: Record<FileKind, readonly string[]> = {
  markdown: ["md", "markdown", "mdx"],
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"],
  html: ["html", "htm"],
  csv: ["csv", "tsv"],
  json: ["json", "jsonl", "yaml", "yml", "toml", "xml"],
  text: ["txt", "log", "rtf"],
  code: [
    "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "go", "rs", "java", "kt", "c", "h", "cpp", "cs", "rb", "php", "sh", "sql", "css", "scss",
    "vue", "svelte",
  ],
  docx: ["docx", "doc"],
  xlsx: ["xlsx", "xls", "xlsm", "ods"],
  pptx: ["pptx", "ppt", "key"],
  audio: ["mp3", "wav", "m4a", "flac", "ogg"],
  video: ["mp4", "mov", "webm", "mkv"],
  other: [],
};

const EXT_KIND: Record<string, FileKind> = {};
for (const kind of Object.keys(KIND_EXTS) as FileKind[]) {
  for (const ext of KIND_EXTS[kind]) EXT_KIND[ext] = kind;
}

export function kindOf(path: string): FileKind {
  const base = path.split("/").pop() ?? path;
  const i = base.lastIndexOf(".");
  if (i <= 0) return "other";
  return EXT_KIND[base.slice(i + 1).toLowerCase()] ?? "other";
}

export function extOf(path: string): string {
  const base = path.split("/").pop() ?? path;
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1).toUpperCase() : "FILE";
}

/** 能当文本读出来显示的类别 */
export function isTextLike(kind: FileKind): boolean {
  return kind === "markdown" || kind === "csv" || kind === "json" || kind === "text" || kind === "code";
}

/** 能当成网页或矢量图执行的内容类型：只能交给沙箱渲染，不能当普通地址打开 */
const ACTIVE_TYPES = new Set(["text/html", "image/svg+xml", "text/xml"]);

export function isActiveContent(contentType: string): boolean {
  return ACTIVE_TYPES.has(contentType);
}

const MIME: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  mdx: "text/markdown",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  wasm: "application/wasm",
  webmanifest: "application/manifest+json",
  html: "text/html",
  htm: "text/html",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/json",
  yaml: "text/yaml",
  yml: "text/yaml",
  toml: "text/toml",
  xml: "text/xml",
  txt: "text/plain",
  log: "text/plain",
  rtf: "text/rtf",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  jsx: "text/javascript",
  ts: "text/x-typescript",
  tsx: "text/x-typescript",
  py: "text/x-python",
  go: "text/x-go",
  rs: "text/x-rust",
  java: "text/x-java",
  kt: "text/x-kotlin",
  c: "text/x-c",
  h: "text/x-c",
  cpp: "text/x-c++",
  cs: "text/x-csharp",
  rb: "text/x-ruby",
  php: "text/x-php",
  sh: "text/x-shellscript",
  sql: "text/x-sql",
  css: "text/css",
  scss: "text/x-scss",
  vue: "text/x-vue",
  svelte: "text/x-svelte",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppt: "application/vnd.ms-powerpoint",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  flac: "audio/flac",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

/** 按文件名后缀定 MIME。服务端只认这里算出来的，不信上传方报的类型。 */
export function contentTypeOf(path: string): string {
  const base = (path.split("/").pop() ?? path).toLowerCase();
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
  return MIME[ext] ?? "application/octet-stream";
}

/** 响应头里的 Content-Type：文本类带上字符集 */
export function responseContentType(contentType: string): string {
  return contentType.startsWith("text/") ? `${contentType}; charset=utf-8` : contentType;
}
