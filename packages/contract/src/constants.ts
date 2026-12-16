/* 各端都要遵守的常量：默认限制、格式要求、请求头和 Cookie 的名字。 */

import type { ApiKeyScope, Visibility } from "./types.ts";

/** 单文件 100 MB、单版本 1 GB、最多 500 个文件 */
export const DEFAULT_LIMITS = {
  maxFileSize: 100 * 1024 * 1024,
  maxVersionSize: 1024 * 1024 * 1024,
  maxFilesPerVersion: 500,
} as const;

export const API_KEY_SCOPES: readonly ApiKeyScope[] = ["publish", "read", "comment"];

export const VISIBILITIES: readonly Visibility[] = ["private", "team"];
export const DEFAULT_VISIBILITY: Visibility = "private";
export const VISIBILITY_LABEL: Record<Visibility, string> = { private: "仅自己可见", team: "团队可见" };

/** 登录名：3 到 20 位小写字母、数字或连字符，以字母或数字开头 */
export const HANDLE_RE = /^[a-z0-9][a-z0-9-]{2,19}$/;
export const HANDLE_MAX_LENGTH = 20;
export const NAME_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 8;
/** 密码只设个很宽的上限，免得有人拿超长密码反复触发哈希计算 */
export const PASSWORD_MAX_LENGTH = 200;

export const ARTIFACT_ID_LENGTH = 6;

/** API 密钥明文的固定开头 */
export const API_KEY_PREFIX = "artkeep_ak_";
/** 列表里显示的前缀长度：固定开头加 6 位随机段 */
export const API_KEY_DISPLAY_LENGTH = API_KEY_PREFIX.length + 6;

export const SESSION_COOKIE = "artkeep_session";

/** 带口令取分享内容时放口令的请求头。放请求头而不放地址，免得进了访问日志和浏览记录 */
export const PASSPHRASE_HEADER = "x-artkeep-passphrase";

export const ROLE_LABEL: Record<"admin" | "member", string> = { admin: "管理员", member: "成员" };

export const DAY = 86_400_000;
