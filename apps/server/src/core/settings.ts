/* 站点设置：公开注册开关、默认可见范围和上传限制。存在 settings 表里，一行一项。 */

import { ApiError, DEFAULT_LIMITS, DEFAULT_VISIBILITY, VISIBILITIES, VISIBILITY_LABEL, formatBytes } from "@artkeep/contract";
import type { Limits, SiteSettings, Visibility } from "@artkeep/contract/types";
import { eq } from "drizzle-orm";
import { settings } from "../db/schema.ts";
import type { Executor } from "../db/index.ts";
import { recordAudit } from "./audit.ts";
import { bad } from "../lib/validate.ts";

const KEY_SIGNUP = "public_signup";
const KEY_DEFAULT_VISIBILITY = "default_visibility";
const KEY_LIMITS = "limits";
const LIMIT_FIELDS = ["maxFileSize", "maxVersionSize", "maxFilesPerVersion"] as const;
const LIMIT_LABEL: Record<keyof Limits, string> = {
  maxFileSize: "单个文件上限",
  maxVersionSize: "单个版本上限",
  maxFilesPerVersion: "每个版本文件数上限",
};
/** 各项的上限：文件和版本最多 1 TB，文件数最多 10000 */
const LIMIT_MAX: Record<keyof Limits, number> = {
  maxFileSize: 1024 ** 4,
  maxVersionSize: 1024 ** 4,
  maxFilesPerVersion: 10_000,
};

function read(db: Executor, key: string): unknown {
  return db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
}

function isLimits(value: unknown): value is Limits {
  if (typeof value !== "object" || value === null) return false;
  const limits = value as Record<string, unknown>;
  return LIMIT_FIELDS.every((field) => {
    const n = limits[field];
    return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= LIMIT_MAX[field];
  });
}

const formatLimit = (field: keyof Limits, value: number) =>
  field === "maxFilesPerVersion" ? `${value} 个文件` : formatBytes(value);

function isVisibility(value: unknown): value is Visibility {
  return typeof value === "string" && (VISIBILITIES as readonly string[]).includes(value);
}

export function getSettings(db: Executor): SiteSettings {
  const saved = read(db, KEY_LIMITS);
  const savedVisibility = read(db, KEY_DEFAULT_VISIBILITY);
  return {
    publicSignup: read(db, KEY_SIGNUP) === true,
    defaultVisibility: isVisibility(savedVisibility) ? savedVisibility : DEFAULT_VISIBILITY,
    limits: isLimits(saved) ? saved : { ...DEFAULT_LIMITS },
  };
}

export function getLimits(db: Executor): Limits {
  return getSettings(db).limits;
}

/** 第一次启动时写入默认值：公开注册关着（第一个账号注册后自动如此），默认仅自己可见，限制用文档里的默认数 */
export function initSettings(db: Executor): void {
  db.insert(settings).values({ key: KEY_SIGNUP, value: false }).onConflictDoNothing().run();
  db.insert(settings).values({ key: KEY_DEFAULT_VISIBILITY, value: DEFAULT_VISIBILITY }).onConflictDoNothing().run();
  db.insert(settings).values({ key: KEY_LIMITS, value: { ...DEFAULT_LIMITS } }).onConflictDoNothing().run();
}

export function updateSettings(db: Executor, at: number, adminId: string, patch: unknown): SiteSettings {
  const input = patch === undefined ? {} : patch;
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw bad("设置要是一个对象");
  const body = input as Record<string, unknown>;
  return db.transaction((tx) => {
    const current = getSettings(tx);
    const changes: string[] = [];
    let publicSignup = current.publicSignup;
    if (body.publicSignup !== undefined) {
      if (typeof body.publicSignup !== "boolean") throw bad("公开注册开关的值不对");
      if (body.publicSignup !== current.publicSignup) {
        tx.update(settings).set({ value: body.publicSignup }).where(eq(settings.key, KEY_SIGNUP)).run();
        publicSignup = body.publicSignup;
        changes.push(publicSignup ? "打开了公开注册" : "关闭了公开注册");
      }
    }
    let defaultVisibility = current.defaultVisibility;
    if (body.defaultVisibility !== undefined) {
      if (!isVisibility(body.defaultVisibility)) throw bad("默认可见范围的值不对");
      if (body.defaultVisibility !== current.defaultVisibility) {
        tx.insert(settings)
          .values({ key: KEY_DEFAULT_VISIBILITY, value: body.defaultVisibility })
          .onConflictDoUpdate({ target: settings.key, set: { value: body.defaultVisibility } })
          .run();
        changes.push(`默认可见范围 ${VISIBILITY_LABEL[current.defaultVisibility]} → ${VISIBILITY_LABEL[body.defaultVisibility]}`);
        defaultVisibility = body.defaultVisibility;
      }
    }
    let limits = current.limits;
    if (body.limits !== undefined) {
      const raw = body.limits;
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw bad("上传限制要是一个对象");
      const next = { ...current.limits };
      for (const field of LIMIT_FIELDS) {
        const value = (raw as Record<string, unknown>)[field];
        if (value === undefined) continue;
        const number = Math.floor(Number(value));
        if (typeof value === "boolean" || !Number.isFinite(number) || number <= 0) {
          throw new ApiError(400, "上传限制必须是大于 0 的整数", "bad_limits");
        }
        if (number > LIMIT_MAX[field]) {
          throw new ApiError(400, `${LIMIT_LABEL[field]}最多 ${formatLimit(field, LIMIT_MAX[field])}`, "bad_limits");
        }
        if (number !== next[field]) {
          changes.push(`${LIMIT_LABEL[field]} ${formatLimit(field, next[field])} → ${formatLimit(field, number)}`);
          next[field] = number;
        }
      }
      if (next.maxVersionSize < next.maxFileSize) {
        throw new ApiError(400, "单个版本的上限不能小于单个文件的上限", "bad_limits");
      }
      limits = next;
      tx.update(settings).set({ value: next }).where(eq(settings.key, KEY_LIMITS)).run();
    }
    if (changes.length > 0) {
      recordAudit(tx, at, { userId: adminId, action: "settings", title: "系统设置", detail: changes.join("；") });
    }
    return { publicSignup, defaultVisibility, limits };
  });
}
