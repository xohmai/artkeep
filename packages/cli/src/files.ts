/* 本地文件收集、项目名推断、以及下载落盘的路径安全检查。 */

import fs from "node:fs";
import path from "node:path";
import { CliError } from "./errors.ts";

export interface LocalFileEntry {
  /** 发布到工件版本里的相对路径，统一用 POSIX 正斜杠 */
  relPath: string;
  /** 本地磁盘上的绝对路径 */
  absPath: string;
  size: number;
}

/** 扫描目录时默认跳过的东西：版本库和依赖目录、系统生成的杂项文件，以及带着密钥的环境配置文件。
    显式写出文件路径时不过滤 */
const IGNORED_NAMES = new Set([".git", "node_modules", ".DS_Store", "Thumbs.db", "desktop.ini"]);
const ENV_TEMPLATE = /\.(example|sample|template)$/i;

function isIgnored(name: string): boolean {
  if (IGNORED_NAMES.has(name)) return true;
  // .env、.env.local 这类是环境配置；.env.example 这类是模板，照常发布
  return /^\.env(\.|$)/.test(name) && !ENV_TEMPLATE.test(name);
}

function toPosix(rel: string): string {
  return rel.split(path.sep).join("/");
}

function walkDirectory(rootAbs: string, currentAbs: string, prefix: string, out: LocalFileEntry[]): void {
  const entries = fs.readdirSync(currentAbs, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (isIgnored(entry.name)) continue;
    // 跳过符号链接，防止目录遍历时意外带出目录外文件或陷入循环
    if (entry.isSymbolicLink()) continue;
    const abs = path.join(currentAbs, entry.name);
    if (entry.isDirectory()) {
      walkDirectory(rootAbs, abs, prefix, out);
    } else if (entry.isFile()) {
      const stat = fs.statSync(abs);
      const inside = toPosix(path.relative(rootAbs, abs));
      const relPath = prefix ? `${prefix}/${inside}` : inside;
      out.push({ relPath, absPath: abs, size: stat.size });
    }
  }
}

/** 收集一个或多个本地文件/目录。单个目录时内部路径相对该目录；多个路径时各自按名展开 */
export function collectLocalPaths(inputs: string[]): LocalFileEntry[] {
  if (inputs.length === 0 || inputs.some((item) => !item.trim())) throw new CliError("请指定要发布的文件或目录路径", "empty_paths");
  const resolved = inputs.map((item) => path.resolve(item));
  const files: LocalFileEntry[] = [];
  const seenRel = new Set<string>();

  const addFile = (entry: LocalFileEntry) => {
    const key = entry.relPath.toLowerCase();
    if (seenRel.has(key)) {
      throw new CliError(`存在重复的文件路径：${entry.relPath}。可以把它们放进同一目录后再发布`, "duplicate_path");
    }
    seenRel.add(key);
    files.push(entry);
  };

  for (const abs of resolved) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      throw new CliError(`找不到文件或目录：${abs}`, "path_not_found");
    }
    if (stat.isFile()) {
      addFile({ relPath: path.basename(abs), absPath: abs, size: stat.size });
    } else if (stat.isDirectory()) {
      // 单目录发布时保留目录内部结构；多路径混合时保留该目录名作为前缀避免冲突
      const prefix = resolved.length === 1 ? "" : path.basename(abs);
      const collected: LocalFileEntry[] = [];
      walkDirectory(abs, abs, prefix, collected);
      for (const entry of collected) addFile(entry);
    } else {
      throw new CliError(`不支持的路径类型：${abs}`, "unsupported_path");
    }
  }

  if (files.length === 0) {
    throw new CliError("目标目录里没有可发布的文件", "empty_directory");
  }
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return files;
}

/** 从目标路径向上寻找最近的 .git 根目录，把目录名当作默认项目名 */
export function detectProjectName(targetPath: string): string {
  const abs = path.resolve(targetPath);
  let dir = abs;
  try {
    if (fs.statSync(abs).isFile()) dir = path.dirname(abs);
  } catch {
    dir = path.dirname(abs);
  }
  for (;;) {
    if (fs.existsSync(path.join(dir, ".git"))) {
      const name = path.basename(dir).trim();
      return name.slice(0, 60);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return "";
    dir = parent;
  }
}

/** 没传 --title 时从文件或目录名推一个默认标题 */
export function defaultTitleFor(targetPath: string): string {
  const abs = path.resolve(targetPath);
  const base = path.basename(abs);
  try {
    if (fs.statSync(abs).isFile()) {
      const ext = path.extname(base);
      const stem = ext && ext.length < base.length ? base.slice(0, -ext.length) : base;
      return stem.slice(0, 120) || base.slice(0, 120);
    }
  } catch {
    // 忽略，下面按名称兜底
  }
  return base.slice(0, 120) || "未命名工件";
}

/** 确认下载落盘路径严格落在目标目录内，防止路径穿越 */
export function safeResolveInside(rootDir: string, relPath: string): string {
  const root = path.resolve(rootDir);
  const segments = relPath.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === "." || seg === ".." || seg.includes("\\") || seg.includes(":"))) {
    throw new CliError(`文件路径不合法：${relPath}`, "unsafe_path");
  }
  const target = path.resolve(root, ...segments);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new CliError(`文件路径超出目标目录：${relPath}`, "unsafe_path");
  }
  return target;
}
