/* 库的概况、存储用量、操作记录，以及管理员对 API 密钥的管理。 */

import { API_KEY_SCOPES, AUDIT_CATEGORIES, ApiError, DAY, categoryOf } from "@artkeep/contract";
import type {
  ApiKey,
  AuditAction,
  AuditCategory,
  AuditParams,
  AuditResult,
  LibraryMeta,
  StorageUsage,
} from "@artkeep/contract/types";
import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { apiKeys, artifacts, auditLog, files, projects, users } from "../db/schema.ts";
import type { UserRow } from "../db/schema.ts";
import type { Executor } from "../db/index.ts";
import { now, type AppContext } from "./context.ts";
import { recordAudit } from "./audit.ts";
import { insertApiKey, type Actor } from "./auth.ts";
import { getSettings } from "./settings.ts";
import { toApiKey, toUser } from "./serialize.ts";
import { asObject, bad, optionalDays, optionalString } from "../lib/validate.ts";

const num = (value: unknown): number => Number(value) || 0;
const sumSize = sql<number>`coalesce(sum(${files.size}), 0)`.mapWith(Number);

/** 每个筛选项对应的操作：追加版本和编辑信息归到发布，撤回和可见范围变更归到分享 */
const CATEGORY_ACTIONS: Record<AuditCategory, AuditAction[]> = {
  publish: ["publish", "append", "update"],
  delete: ["delete"],
  share: ["share", "unshare", "visibility"],
  member: ["member"],
  key: ["key"],
  settings: ["settings"],
  login: ["login"],
};

/* ---------- 库概况 ---------- */

export function getLibraryMeta(ctx: AppContext, actor: Actor, options: { includeAll?: boolean } = {}): LibraryMeta {
  const db = ctx.db;
  const includeAll = actor.user.role === "admin" && options.includeAll === true;
  const access = includeAll ? undefined : or(eq(artifacts.visibility, "team"), eq(artifacts.createdById, actor.user.id));
  const visible = db
    .select({
      projectId: artifacts.projectId,
      versionCount: artifacts.versionCount,
      size: artifacts.size,
      tags: artifacts.tags,
    })
    .from(artifacts)
    .where(access)
    .all();

  let versionCount = 0;
  let bytes = 0;
  const projectIds = new Set<string>();
  const tagCounts = new Map<string, number>();
  for (const row of visible) {
    versionCount += row.versionCount;
    bytes += row.size;
    if (row.projectId !== null) projectIds.add(row.projectId);
    for (const tag of row.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }

  const visibleProjects =
    projectIds.size > 0
      ? db
          .select({ id: projects.id, name: projects.name })
          .from(projects)
          .where(inArray(projects.id, [...projectIds]))
          .all()
          .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"))
      : [];

  const siteSettings = getSettings(db);
  return {
    limits: siteSettings.limits,
    defaultVisibility: siteSettings.defaultVisibility,
    stats: { artifacts: visible.length, versions: versionCount, projects: visibleProjects.length, bytes },
    users: db
      .select()
      .from(users)
      .all()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(toUser),
    projects: visibleProjects,
    tags: [...tagCounts.entries()]
      .map(([name, total]) => ({ name, count: total }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/* ---------- 存储用量 ---------- */

export function getStorageUsage(ctx: AppContext): StorageUsage {
  const db = ctx.db;
  const totals = db.select({ bytes: sumSize, fileCount: count() }).from(files).get();
  const versionCount = num(db.select({ n: sql<number>`count(distinct ${files.versionId})` }).from(files).get()?.n);
  const projectNames = new Map(db.select({ id: projects.id, name: projects.name }).from(projects).all().map((p) => [p.id, p.name]));
  const projectRows = db
    .select({ projectId: artifacts.projectId, bytes: sumSize })
    .from(files)
    .innerJoin(artifacts, eq(files.artifactId, artifacts.id))
    .groupBy(artifacts.projectId)
    .all();
  const kindRows = db.select({ kind: files.kind, bytes: sumSize }).from(files).groupBy(files.kind).all();
  return {
    usedBytes: num(totals?.bytes),
    // 取不到磁盘容量时是 0，表示不限
    quotaBytes: ctx.config.quotaBytes ?? 0,
    versions: versionCount,
    files: num(totals?.fileCount),
    byProject: projectRows
      .map((row) => ({
        id: row.projectId,
        name: row.projectId === null ? "未归入项目" : (projectNames.get(row.projectId) ?? "已删除的项目"),
        bytes: num(row.bytes),
      }))
      .sort((a, b) => b.bytes - a.bytes),
    byKind: kindRows
      .map((row) => ({ kind: row.kind, bytes: num(row.bytes) }))
      .sort((a, b) => b.bytes - a.bytes),
  };
}

/* ---------- 操作记录 ---------- */

export function listAudit(ctx: AppContext, params: AuditParams): AuditResult {
  const db = ctx.db;
  const counts = Object.fromEntries(AUDIT_CATEGORIES.map((category) => [category, 0])) as Record<AuditCategory, number>;
  for (const row of db.select({ action: auditLog.action, n: count() }).from(auditLog).groupBy(auditLog.action).all()) {
    counts[categoryOf(row.action)] += num(row.n);
  }
  const conditions = [];
  if (params.category !== undefined && params.category in CATEGORY_ACTIONS) {
    conditions.push(inArray(auditLog.action, CATEGORY_ACTIONS[params.category]));
  }
  if (params.userId) conditions.push(eq(auditLog.userId, params.userId));
  const q = params.q?.trim().toLowerCase();
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(
      or(
        sql`${auditLog.title} LIKE ${pattern} ESCAPE '\\'`,
        sql`${auditLog.detail} LIKE ${pattern} ESCAPE '\\'`,
        sql`exists (select 1 from ${users} where ${users.id} = ${auditLog.userId} and ${users.name} LIKE ${pattern} ESCAPE '\\')`,
      ),
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const total = num(db.select({ n: count() }).from(auditLog).where(where).get()?.n);
  const offset = Math.max(0, Math.floor(num(params.offset)));
  const limit = Math.min(Math.max(Math.floor(num(params.limit) || 30), 1), 200);
  const rows = db
    .select()
    .from(auditLog)
    .where(where)
    .orderBy(desc(auditLog.at), sql`rowid desc`)
    .limit(limit)
    .offset(offset)
    .all();
  return {
    items: rows.map((row) => ({
      id: row.id,
      at: row.at,
      userId: row.userId,
      action: row.action,
      artifactId: row.artifactId ?? undefined,
      title: row.title,
      detail: row.detail,
    })),
    total,
    counts,
  };
}

/* ---------- API 密钥（管理员） ---------- */

export function listApiKeys(db: Executor): ApiKey[] {
  return db
    .select()
    .from(apiKeys)
    .all()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toApiKey);
}

/** 管理员给某位成员创建密钥。明文只在这次返回里出现 */
export function createApiKeyFor(ctx: AppContext, admin: UserRow, input: unknown): { key: ApiKey; secret: string } {
  const body = asObject(input, "密钥信息");
  const name = (optionalString(body.name, "用途") ?? "").trim();
  if (!name || name.length > 30) throw new ApiError(400, "名称需要 1 到 30 个字", "bad_name");
  const ownerId = optionalString(body.ownerId, "所有者") ?? "";
  const rawScopes = body.scopes ?? [];
  if (!Array.isArray(rawScopes)) throw bad("权限要是一个数组");
  // 顺手去重，顺序固定
  const scopes = API_KEY_SCOPES.filter((scope) => rawScopes.includes(scope));
  if (scopes.length === 0) throw new ApiError(400, "至少选一项权限", "bad_scopes");
  const expiresDays = optionalDays(body.expiresDays, "有效期") ?? null;
  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const owner = tx.select().from(users).where(eq(users.id, ownerId)).get();
    if (!owner) throw new ApiError(400, "要选一位所有者", "bad_owner");
    if (owner.status !== "active") throw new ApiError(400, "不能给已停用的成员创建密钥", "owner_disabled");
    const created = insertApiKey(tx, at, {
      name,
      ownerId: owner.id,
      scopes,
      expiresAt: expiresDays === null ? null : at + expiresDays * DAY,
      via: "web",
    });
    recordAudit(tx, at, { userId: admin.id, action: "key", title: name, detail: `为「${owner.name}」创建了密钥「${name}」` });
    return { key: toApiKey(created.row), secret: created.secret };
  });
}

export function revokeApiKey(ctx: AppContext, admin: UserRow, id: string): ApiKey {
  return ctx.db.transaction((tx) => {
    const key = tx.select().from(apiKeys).where(eq(apiKeys.id, id)).get();
    if (!key) throw new ApiError(404, "密钥不存在", "not_found");
    if (key.revokedAt === null) {
      const at = now(ctx);
      tx.update(apiKeys).set({ revokedAt: at }).where(eq(apiKeys.id, key.id)).run();
      key.revokedAt = at;
      const owner = tx.select({ name: users.name }).from(users).where(eq(users.id, key.ownerId)).get();
      recordAudit(tx, at, {
        userId: admin.id,
        action: "key",
        title: key.name,
        detail: `吊销了「${owner?.name ?? "已删除的成员"}」的密钥「${key.name}」`,
      });
    }
    return toApiKey(key);
  });
}
