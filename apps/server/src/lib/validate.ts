/* 把请求体里不认识的值检查成能用的类型。接口的每个入口都先过这里，类型不对就回 400。 */

import { ApiError } from "@artkeep/contract";

export const bad = (message: string, code = "bad_request") => new ApiError(400, message, code);

export function asObject(value: unknown, what = "请求体"): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad(`${what}要是一个对象`);
  return value as Record<string, unknown>;
}

export function asString(value: unknown, what: string): string {
  if (typeof value !== "string") throw bad(`${what}要是字符串`);
  return value;
}

export function optionalString(value: unknown, what: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return asString(value, what);
}

export function optionalBoolean(value: unknown, what: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw bad(`${what}要是 true 或 false`);
  return value;
}

export function optionalNumber(value: unknown, what: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw bad(`${what}要是数字`);
  return value;
}

/** 整数天数：null 表示永久，不传表示不改 */
export function optionalDays(value: unknown, what: string, max = 3650): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const days = optionalNumber(value, what);
  if (days === undefined || !Number.isInteger(days) || days <= 0 || days > max) {
    throw bad(`${what}要是 1 到 ${max} 之间的整数（天），或者 null 表示永久`);
  }
  return days;
}
