/* 管理后台的接口：成员、API 密钥、系统设置、存储用量、操作记录。只有管理员能用。 */

import { Hono } from "hono";
import type { Context } from "hono";
import { ApiError } from "@artkeep/contract";
import type { AuditCategory, AuditParams, Role } from "@artkeep/contract/types";
import type { UserRow } from "../../db/schema.ts";
import { addMember } from "../../core/auth.ts";
import { listMembers, updateMember } from "../../core/members.ts";
import { createApiKeyFor, getStorageUsage, listApiKeys, listAudit, revokeApiKey } from "../../core/library.ts";
import { getSettings, updateSettings } from "../../core/settings.ts";
import { requireAdmin } from "../../core/policy.ts";
import { toUser } from "../../core/serialize.ts";
import { asString } from "../../lib/validate.ts";
import { assertSameOrigin, readJsonBody } from "../request.ts";
import type { AppEnv } from "../request.ts";

/** 要管理员身份，返回这个成员 */
function adminFor(c: Context<AppEnv>): UserRow {
  return requireAdmin(c.get("actor"));
}

/** 管理员的写操作：另外过来源校验 */
function adminWrite(c: Context<AppEnv>): UserRow {
  const admin = adminFor(c);
  if (c.get("actor")?.kind === "session") assertSameOrigin(c);
  return admin;
}

const ROLES: readonly Role[] = ["admin", "member"];
const CATEGORIES: readonly AuditCategory[] = ["publish", "delete", "share", "member", "key", "settings", "login"];

function parseAuditParams(c: Context<AppEnv>): AuditParams {
  const one = (key: string) => c.req.query(key);
  const offset = Number(one("offset"));
  const limit = Number(one("limit"));
  const category = one("category") as AuditCategory | undefined;
  return {
    category: category && CATEGORIES.includes(category) ? category : undefined,
    userId: one("userId") || undefined,
    q: one("q")?.trim() || undefined,
    offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : undefined,
    limit: Number.isSafeInteger(limit) && limit >= 1 ? limit : undefined,
  };
}

export function adminRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  /* ---------- 成员 ---------- */

  api.get("/admin/members", (c) => {
    adminFor(c);
    return c.json(listMembers(c.get("ctx").db));
  });

  api.post("/admin/members", async (c) => {
    const admin = adminWrite(c);
    const body = await readJsonBody(c);
    const role = body.role as Role;
    if (!ROLES.includes(role)) throw new ApiError(400, "角色只能是管理员或成员", "bad_role");
    const user = await addMember(c.get("ctx"), admin, {
      name: asString(body.name, "姓名"),
      handle: asString(body.handle, "用户名"),
      password: asString(body.password, "密码"),
      role,
    });
    return c.json(toUser(user));
  });

  api.patch("/admin/members/:id", async (c) => {
    const admin = adminWrite(c);
    return c.json(toUser(updateMember(c.get("ctx"), admin, c.req.param("id"), await readJsonBody(c))));
  });

  /* ---------- API 密钥 ---------- */

  api.get("/admin/api-keys", (c) => {
    adminFor(c);
    return c.json(listApiKeys(c.get("ctx").db));
  });

  api.post("/admin/api-keys", async (c) => {
    const admin = adminWrite(c);
    return c.json(createApiKeyFor(c.get("ctx"), admin, await readJsonBody(c)));
  });

  api.delete("/admin/api-keys/:id", (c) => {
    const admin = adminWrite(c);
    return c.json(revokeApiKey(c.get("ctx"), admin, c.req.param("id")));
  });

  /* ---------- 系统设置 ---------- */

  api.get("/admin/settings", (c) => {
    adminFor(c);
    return c.json(getSettings(c.get("ctx").db));
  });

  api.patch("/admin/settings", async (c) => {
    const admin = adminWrite(c);
    const ctx = c.get("ctx");
    return c.json(updateSettings(ctx.db, ctx.now(), admin.id, await readJsonBody(c)));
  });

  api.get("/admin/storage", (c) => {
    adminFor(c);
    return c.json(getStorageUsage(c.get("ctx")));
  });

  api.get("/admin/audit", (c) => {
    adminFor(c);
    return c.json(listAudit(c.get("ctx"), parseAuditParams(c)));
  });

  return api;
}
