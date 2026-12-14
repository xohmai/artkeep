import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** 合并 Tailwind 类名，后面的同名工具覆盖前面的。 */
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const BYTES_UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTES_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const fixed = value >= 100 || unit === 0 ? 0 : digits;
  return `${value.toFixed(fixed)} ${BYTES_UNITS[unit]}`;
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat("zh-CN").format(n);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** 相对时间：刚刚 / 5 分钟前 / 3 小时前 / 昨天 14:20 / 12 月 3 日 / 2025 年 12 月 3 日 */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const diff = now - timestamp;
  if (diff < MINUTE) return "刚刚";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} 分钟前`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时前`;
  const date = new Date(timestamp);
  const today = new Date(now);
  if (sameDay(date, new Date(today.getTime() - DAY))) return `昨天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.getFullYear() === today.getFullYear()) return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/** 绝对时间：2026-12-11 14:20 */
export function formatDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 只要日期：2026-12-11 */
export function formatDate(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 到期时间：3 天后到期 / 2 小时后到期 / 已于 12 月 3 日过期 */
export function formatExpiry(expiresAt: number | null, now: number = Date.now()): string {
  if (expiresAt === null) return "永久有效";
  const diff = expiresAt - now;
  if (diff <= 0) return `已于 ${formatRelativeTime(expiresAt, now).replace("前", "")}过期`;
  if (diff < HOUR) return `${Math.max(1, Math.floor(diff / MINUTE))} 分钟后到期`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时后到期`;
  return `${Math.ceil(diff / DAY)} 天后到期`;
}

/** 把数字版的期限换算成给用户看的说法 */
export function formatWindow(days: number | null): string {
  if (days === null) return "永久";
  if (days === 1) return "24 小时";
  if (days < 30) return `${days} 天`;
  const months = Math.round(days / 30);
  return `${months} 个月`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return "不到 1 秒";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function randomId(length = 8): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function singular(n: number, unit: string) {
  return `${formatCount(n)} ${unit}`;
}

export function extname(path: string): string {
  const base = path.split("/").pop() ?? path;
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1).toLowerCase() : "";
}

export function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i > 0 ? path.slice(0, i) : "";
}
