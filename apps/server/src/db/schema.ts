/* 数据表。改了这里的结构之后运行 pnpm db:generate 生成迁移；
   drizzle/ 里已经生成的迁移不要手改，服务端启动时会按顺序执行它们。 */

import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { ApiKeyScope, AuditAction, DeviceStatus, FileKind, PublishSource, Role, UserStatus, Visibility } from "@artkeep/contract/types";

const ms = (name: string) => integer(name, { mode: "number" });
const flag = (name: string) => integer(name, { mode: "boolean" });

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** 一律存小写，登录时不区分大小写 */
    handle: text("handle").notNull(),
    role: text("role").$type<Role>().notNull(),
    status: text("status").$type<UserStatus>().notNull(),
    /** argon2id 哈希 */
    passwordHash: text("password_hash").notNull(),
    createdAt: ms("created_at").notNull(),
    lastSeenAt: ms("last_seen_at"),
  },
  (t) => [uniqueIndex("users_handle_idx").on(t.handle)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 令牌的 SHA-256，明文只出现在 Cookie 里 */
    tokenHash: text("token_hash").notNull(),
    createdAt: ms("created_at").notNull(),
    expiresAt: ms("expires_at").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
  },
  (t) => [uniqueIndex("sessions_token_idx").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scopes: text("scopes", { mode: "json" }).$type<ApiKeyScope[]>().notNull(),
    /** 明文的开头几位，列表里用来辨认 */
    prefix: text("prefix").notNull(),
    /** 密钥的 SHA-256 */
    keyHash: text("key_hash").notNull(),
    /** 管理员在网页上创建的，还是 CLI 用设备码登录时生成的 */
    via: text("via").$type<"web" | "device">().notNull(),
    createdAt: ms("created_at").notNull(),
    expiresAt: ms("expires_at"),
    lastUsedAt: ms("last_used_at"),
    revokedAt: ms("revoked_at"),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.keyHash), index("api_keys_owner_idx").on(t.ownerId)],
);

export const deviceCodes = sqliteTable(
  "device_codes",
  {
    /** 设备码的 SHA-256 */
    deviceHash: text("device_hash").primaryKey(),
    /** 给人核对用的码，形如 WDJB-MJHT */
    userCode: text("user_code").notNull(),
    clientName: text("client_name").notNull(),
    status: text("status").$type<DeviceStatus>().notNull(),
    /** 同意授权的成员 */
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: ms("created_at").notNull(),
    expiresAt: ms("expires_at").notNull(),
  },
  (t) => [uniqueIndex("device_codes_user_code_idx").on(t.userCode)],
);

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [uniqueIndex("projects_name_idx").on(t.name)],
);

export const artifacts = sqliteTable(
  "artifacts",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull(),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    /** 存量迁移默认 team，新建工件按站点默认设置或用户选择写入 */
    visibility: text("visibility").$type<Visibility>().notNull().default("team"),
    createdById: text("created_by_id")
      .notNull()
      .references(() => users.id),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
    /* 下面几列是最新版本的汇总，发布时一起更新，列表页不用再把每个工件的文件都读一遍 */
    versionCount: integer("version_count").notNull(),
    latestVersion: integer("latest_version").notNull(),
    fileCount: integer("file_count").notNull(),
    /** 最新版本的文件总字节数 */
    size: integer("size").notNull(),
    mainKind: text("main_kind").$type<FileKind>().notNull(),
    mainPath: text("main_path").notNull(),
    /** 主文件的 ID，取内容时用 */
    mainFileId: text("main_file_id").notNull(),
    /** 主文件开头几行，只有文本类文件才有 */
    snippet: text("snippet"),
  },
  (t) => [
    index("artifacts_project_idx").on(t.projectId),
    index("artifacts_creator_idx").on(t.createdById),
    index("artifacts_updated_idx").on(t.updatedAt),
    index("artifacts_visibility_idx").on(t.visibility),
  ],
);

export const versions = sqliteTable(
  "versions",
  {
    id: text("id").primaryKey(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    /** 从 1 开始递增 */
    number: integer("number").notNull(),
    message: text("message").notNull(),
    createdAt: ms("created_at").notNull(),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    source: text("source").$type<PublishSource>().notNull(),
    mainPath: text("main_path").notNull(),
  },
  (t) => [uniqueIndex("versions_number_idx").on(t.artifactId, t.number)],
);

export const files = sqliteTable(
  "files",
  {
    id: text("id").primaryKey(),
    versionId: text("version_id")
      .notNull()
      .references(() => versions.id, { onDelete: "cascade" }),
    /** 冗余存一份工件 ID 和版本号，取文件内容时不用再绕到版本表 */
    artifactId: text("artifact_id").notNull(),
    versionNumber: integer("version_number").notNull(),
    /** 版本内的相对路径，已经清洗过 */
    path: text("path").notNull(),
    size: integer("size").notNull(),
    kind: text("kind").$type<FileKind>().notNull(),
    /** 服务端按扩展名算出来的，不采用上传方报的类型 */
    contentType: text("content_type").notNull(),
    sha256: text("sha256").notNull(),
  },
  (t) => [uniqueIndex("files_path_idx").on(t.versionId, t.path), index("files_artifact_idx").on(t.artifactId)],
);

export const comments = sqliteTable(
  "comments",
  {
    id: text("id").primaryKey(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    /** 是否由 agent 写入 */
    byAgent: flag("by_agent").notNull(),
    body: text("body").notNull(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("comments_artifact_idx").on(t.artifactId)],
);

export const shares = sqliteTable(
  "shares",
  {
    id: text("id").primaryKey(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    createdById: text("created_by_id")
      .notNull()
      .references(() => users.id),
    createdAt: ms("created_at").notNull(),
    expiresAt: ms("expires_at"),
    /** 口令的 argon2id 哈希，null 表示不需要口令 */
    passphraseHash: text("passphrase_hash"),
    revokedAt: ms("revoked_at"),
    visitCount: integer("visit_count").notNull(),
    lastVisitedAt: ms("last_visited_at"),
    /** 出现在分享地址里的随机串 */
    token: text("token").notNull(),
    allowDownload: flag("allow_download").notNull(),
  },
  (t) => [uniqueIndex("shares_token_idx").on(t.token), index("shares_artifact_idx").on(t.artifactId)],
);

/** 站点设置，一行一项，值存 JSON */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});

export const auditLog = sqliteTable(
  "audit",
  {
    id: text("id").primaryKey(),
    at: ms("at").notNull(),
    /** 系统动作时为 null */
    userId: text("user_id"),
    action: text("action").$type<AuditAction>().notNull(),
    artifactId: text("artifact_id"),
    title: text("title").notNull(),
    detail: text("detail").notNull(),
  },
  (t) => [index("audit_at_idx").on(t.at), index("audit_user_idx").on(t.userId)],
);

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type ApiKeyRow = typeof apiKeys.$inferSelect;
export type DeviceCodeRow = typeof deviceCodes.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type ArtifactRow = typeof artifacts.$inferSelect;
export type VersionRow = typeof versions.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
export type ShareRow = typeof shares.$inferSelect;
