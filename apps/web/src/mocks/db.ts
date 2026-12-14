/* 演示数据库：第一次打开时用 seed.ts 生成一份，之后存在 localStorage 里。
   接入服务端后，这个文件整个换成 HTTP 请求。 */

import type {
  ApiKey,
  Artifact,
  ArtifactFile,
  ArtifactVersion,
  AuditEntry,
  Comment,
  Limits,
  ShareLink,
  SiteSettings,
  User,
} from "@/lib/types";
import { randomId } from "@/lib/utils";
import { contentTypeOf, kindOf } from "@/lib/file-kind";
import { DEMO_USER_ID, SEED_API_KEYS, SEED_ARTIFACTS, SEED_PROJECTS, SEED_USERS, SEED_VERSION } from "./seed";
import { contents, type MockContent } from "./contents";

const KEY = "artkeep.mock.db.v1";
const HOUR = 3_600_000;
const encoder = new TextEncoder();

export const DEFAULT_LIMITS: Limits = {
  maxFileSize: 100 * 1024 * 1024,
  maxVersionSize: 1024 * 1024 * 1024,
  maxFilesPerVersion: 500,
};

/** 演示环境的存储配额 */
export const STORAGE_QUOTA = 20 * 1024 * 1024 * 1024;

const DAY = 24 * HOUR;

/** 密钥明文的开头几位，列表里用它来辨认 */
export function keyPrefix(secret: string): string {
  // 固定前缀加随机段的前 6 位，列表里靠它对上是哪一把
  return secret.startsWith("artkeep_ak_") ? `${secret.slice(0, 17)}…` : `${secret.slice(0, 10)}…`;
}

/** 往操作记录里写一条。数据改完之后调用，时间默认取现在。 */
export function recordAudit(db: Db, entry: Omit<AuditEntry, "id" | "at"> & { at?: number }): void {
  db.audit.unshift({
    id: `a-${randomId(10)}`,
    at: entry.at ?? Date.now(),
    userId: entry.userId,
    action: entry.action,
    artifactId: entry.artifactId,
    title: entry.title,
    detail: entry.detail,
  });
}

/** 上传进来的文件内容：文本、网页和图片可以直接预览。 */
export type StoredContent =
  | { kind: "text"; text: string }
  | { kind: "html"; html: string }
  | { kind: "image"; dataUrl: string };

export type AnyContent = MockContent | StoredContent;

export interface DbProject {
  id: string;
  name: string;
  createdAt: number;
}

export interface Db {
  version: number;
  /** 种子数据的生成时间。每次打开都会把种子记录的时间整体平移，让「几小时前」不过期 */
  seededAt: number;
  users: User[];
  projects: DbProject[];
  artifacts: Artifact[];
  comments: Comment[];
  shares: ShareLink[];
  /** 上传文件的内容，键是 contentId */
  contents: Record<string, StoredContent>;
  /** 管理员添加的成员和公开注册的账号自己设的密码；种子账号不在这里，统一用演示密码 */
  credentials: Record<string, string>;
  apiKeys: ApiKey[];
  settings: SiteSettings;
  /** 操作记录，新的在前 */
  audit: AuditEntry[];
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function tokenFor(seed: string, length = 8): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let h = hashString(seed);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[h % alphabet.length];
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
  }
  return out;
}

export function estimateSize(contentId?: string, size?: number): number {
  if (size !== undefined) return size;
  const content = contentId ? contents[contentId] : undefined;
  if (!content) return 1024;
  if (content.kind === "text") return encoder.encode(content.text).length;
  if (content.kind === "html") return encoder.encode(content.html).length;
  if (content.kind === "image") return encoder.encode(content.svg).length;
  return 4096;
}

function buildSeed(now: number): Db {
  const projects: DbProject[] = SEED_PROJECTS.map((project, i) => ({
    ...project,
    createdAt: now - (60 - i * 6) * HOUR,
  }));
  const artifacts: Artifact[] = [];
  const comments: Comment[] = [];
  const shares: ShareLink[] = [];

  for (const seed of SEED_ARTIFACTS) {
    const versions: ArtifactVersion[] = seed.versions.map((version, i) => {
      const number = i + 1;
      const files: ArtifactFile[] = version.files.map((file) => ({
        id: `${seed.id}-v${number}/${file.path}`,
        path: file.path,
        size: estimateSize(file.contentId, file.size),
        kind: kindOf(file.path),
        contentType: contentTypeOf(file.path),
        contentId: file.contentId ?? null,
      }));
      const mainPath = version.main ?? files[0]?.path ?? "";
      if (!files.some((file) => file.path === mainPath) && files[0]) files[0].path = mainPath;
      return {
        id: `${seed.id}-v${number}`,
        number,
        message: version.message,
        createdAt: now - version.hoursAgo * HOUR,
        authorId: version.by,
        source: version.source,
        mainPath,
        files,
      };
    });
    artifacts.push({
      id: seed.id,
      title: seed.title,
      description: seed.description,
      tags: seed.tags ?? [],
      projectId: seed.project ?? null,
      createdById: seed.by,
      createdAt: versions[0]?.createdAt ?? now,
      updatedAt: versions[versions.length - 1]?.createdAt ?? now,
      versions,
    });
    seed.comments?.forEach((comment, i) => {
      comments.push({
        id: `${seed.id}-c${i + 1}`,
        artifactId: seed.id,
        versionNumber: comment.on,
        authorId: comment.by,
        byAgent: Boolean(comment.agent),
        body: comment.body,
        createdAt: now - comment.hoursAgo * HOUR,
      });
    });
    seed.shares?.forEach((share, i) => {
      const createdAt = now - share.hoursAgo * HOUR;
      shares.push({
        id: `${seed.id}-s${i + 1}`,
        artifactId: seed.id,
        createdById: share.by,
        createdAt,
        expiresAt: share.expiresInHours ? createdAt + share.expiresInHours * HOUR : null,
        passphrase: share.passphrase ?? null,
        revokedAt: share.revokedHoursAgo !== undefined ? now - share.revokedHoursAgo * HOUR : null,
        visitCount: share.visits ?? 0,
        lastVisitedAt: share.lastVisitHoursAgo !== undefined ? now - share.lastVisitHoursAgo * HOUR : null,
        token: tokenFor(`${seed.id}-s${i + 1}`),
        allowDownload: share.allowDownload ?? true,
      });
    });
  }

  const users: User[] = SEED_USERS.map((user) => ({
    id: user.id,
    name: user.name,
    handle: user.handle,
    role: user.role,
    status: user.disabled ? "disabled" : "active",
    createdAt: now - user.joinedDaysAgo * DAY,
    lastSeenAt: user.lastSeenHoursAgo === undefined ? null : now - user.lastSeenHoursAgo * HOUR,
  }));
  const apiKeys: ApiKey[] = SEED_API_KEYS.map((seed) => {
    const createdAt = now - seed.hoursAgo * HOUR;
    return {
      id: seed.id,
      name: seed.name,
      ownerId: seed.by,
      scopes: [...seed.scopes],
      createdAt,
      expiresAt: seed.expiresInHours ? createdAt + seed.expiresInHours * HOUR : null,
      lastUsedAt: seed.lastUsedHoursAgo === undefined ? null : now - seed.lastUsedHoursAgo * HOUR,
      revokedAt: seed.revokedHoursAgo === undefined ? null : now - seed.revokedHoursAgo * HOUR,
      prefix: keyPrefix(`artkeep_ak_${tokenFor(`prefix:${seed.id}`, 22)}`),
    };
  });

  return {
    version: SEED_VERSION,
    seededAt: now,
    users,
    projects,
    artifacts,
    comments,
    shares,
    contents: {},
    credentials: {},
    apiKeys,
    settings: { publicSignup: false, limits: { ...DEFAULT_LIMITS } },
    audit: buildSeedAudit(now, artifacts, shares, users, apiKeys),
  };
}

/** 种子数据的操作记录：从已有的发布、分享、成员和密钥倒推出来 */
function buildSeedAudit(now: number, artifacts: Artifact[], shares: ShareLink[], users: User[], apiKeys: ApiKey[]): AuditEntry[] {
  const out: AuditEntry[] = [];
  const titleOf = (artifactId: string) => artifacts.find((artifact) => artifact.id === artifactId)?.title ?? "已删除的工件";
  const nameOf = (userId: string) => users.find((user) => user.id === userId)?.name ?? "已删除的成员";

  for (const artifact of artifacts) {
    artifact.versions.forEach((version, i) => {
      out.push({
        id: `${version.id}-audit`,
        at: version.createdAt,
        userId: version.authorId,
        action: i === 0 ? "publish" : "append",
        artifactId: artifact.id,
        title: artifact.title,
        detail: i === 0 ? `首次发布 v1 · ${version.files.length} 个文件` : `发布 v${version.number} · ${version.message}`,
      });
    });
  }
  for (const share of shares) {
    out.push({
      id: `${share.id}-audit`,
      at: share.createdAt,
      userId: share.createdById,
      action: "share",
      artifactId: share.artifactId,
      title: titleOf(share.artifactId),
      detail: share.passphrase
        ? "创建了带口令的分享链接"
        : share.allowDownload
          ? "创建了分享链接，允许下载"
          : "创建了分享链接，只能在线查看",
    });
    if (share.revokedAt !== null) {
      out.push({
        id: `${share.id}-unshare`,
        at: share.revokedAt,
        userId: share.createdById,
        action: "unshare",
        artifactId: share.artifactId,
        title: titleOf(share.artifactId),
        detail: "撤回了分享链接",
      });
    }
  }
  for (const user of users) {
    const first = user.id === DEMO_USER_ID;
    out.push({
      id: `${user.id}-join`,
      at: user.createdAt,
      userId: first ? null : DEMO_USER_ID,
      action: "member",
      title: user.name,
      detail: first ? "初始化站点时创建的管理员账号" : `添加了成员「${user.name}」`,
    });
    if (user.status === "disabled") {
      out.push({
        id: `${user.id}-disabled`,
        at: now - 30.2 * DAY,
        userId: DEMO_USER_ID,
        action: "member",
        title: user.name,
        detail: `停用了成员「${user.name}」，原因：项目结束`,
      });
    }
  }
  // 最近几天的登录：每个在用的成员隔一两天来一次
  users.forEach((user, i) => {
    if (!user.lastSeenAt || user.status !== "active") return;
    const times = 3 + (i % 3);
    for (let n = 0; n < times; n += 1) {
      const at = user.lastSeenAt - n * (22 + i * 3) * HOUR;
      if (now - at > 7 * DAY) break;
      out.push({ id: `${user.id}-login-${n}`, at, userId: user.id, action: "login", title: user.name, detail: "登录" });
    }
  });
  for (const key of apiKeys) {
    out.push({
      id: `${key.id}-audit`,
      at: key.createdAt,
      userId: DEMO_USER_ID,
      action: "key",
      title: key.name,
      detail: `为「${nameOf(key.ownerId)}」创建了密钥「${key.name}」`,
    });
    if (key.revokedAt !== null) {
      out.push({
        id: `${key.id}-revoke`,
        at: key.revokedAt,
        userId: DEMO_USER_ID,
        action: "key",
        title: key.name,
        detail: `吊销了「${nameOf(key.ownerId)}」的密钥「${key.name}」`,
      });
    }
  }
  out.push({ id: "settings-1", at: now - 52 * DAY, userId: DEMO_USER_ID, action: "settings", title: "上传限制", detail: "把单个文件上限从 50 MB 调到 100 MB" });
  out.push({ id: "settings-2", at: now - 61 * DAY, userId: DEMO_USER_ID, action: "settings", title: "公开注册", detail: "关闭了公开注册" });
  out.push({ id: "deleted-1", at: now - 37 * HOUR, userId: "u-zhou", action: "delete", title: "11 月竞品监测周报", detail: "删除了工件（3 个版本、7 个文件）" });

  return out.sort((a, b) => b.at - a.at);
}

/** 种子记录跟着「现在」走，用户自己发布的记录保持原时间。 */
function refreshSeedTimes(db: Db, now: number) {
  const shift = now - db.seededAt;
  if (shift <= 0) return db;
  const isSeed = (time: number) => time <= db.seededAt + 1000;
  const move = (time: number) => (isSeed(time) ? time + shift : time);
  const moveOptional = (time: number | null) => (time === null ? null : move(time));
  for (const artifact of db.artifacts) {
    for (const version of artifact.versions) version.createdAt = move(version.createdAt);
    artifact.createdAt = move(artifact.createdAt);
    artifact.updatedAt = move(artifact.updatedAt);
  }
  for (const comment of db.comments) comment.createdAt = move(comment.createdAt);
  for (const share of db.shares) {
    share.createdAt = move(share.createdAt);
    share.expiresAt = moveOptional(share.expiresAt);
    share.revokedAt = moveOptional(share.revokedAt);
    share.lastVisitedAt = moveOptional(share.lastVisitedAt);
  }
  for (const project of db.projects) project.createdAt = move(project.createdAt);
  for (const user of db.users) {
    user.createdAt = move(user.createdAt);
    user.lastSeenAt = moveOptional(user.lastSeenAt);
  }
  for (const key of db.apiKeys) {
    key.createdAt = move(key.createdAt);
    key.expiresAt = moveOptional(key.expiresAt);
    key.lastUsedAt = moveOptional(key.lastUsedAt);
    key.revokedAt = moveOptional(key.revokedAt);
  }
  for (const entry of db.audit) entry.at = move(entry.at);
  db.seededAt = now;
  return db;
}

/** 存下来的数据缺了任何一块就当没有，重新生成一份，免得页面报错 */
function isDb(value: unknown): value is Db {
  if (!value || typeof value !== "object") return false;
  const db = value as Partial<Db>;
  return (
    db.version === SEED_VERSION &&
    typeof db.seededAt === "number" &&
    Array.isArray(db.users) &&
    Array.isArray(db.projects) &&
    Array.isArray(db.artifacts) &&
    Array.isArray(db.comments) &&
    Array.isArray(db.shares) &&
    Boolean(db.contents) &&
    typeof db.contents === "object" &&
    Boolean(db.credentials) &&
    Array.isArray(db.apiKeys) &&
    db.settings !== undefined &&
    Boolean(db.settings.limits) &&
    typeof db.settings.publicSignup === "boolean" &&
    Array.isArray(db.audit)
  );
}

function load(): Db {
  let stored: Db | null = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isDb(parsed)) stored = parsed;
    }
  } catch {
    stored = null;
  }
  if (!stored) return buildSeed(Date.now());
  return refreshSeedTimes(stored, Date.now());
}

let cache: Db | null = null;

export function getDb(): Db {
  if (!cache) cache = load();
  return cache;
}

export function persist() {
  if (!cache) return;
  const snapshot = JSON.stringify(cache);
  try {
    localStorage.setItem(KEY, snapshot);
    return;
  } catch {
    // 空间不够时放弃保存上传文件的内容，只保留元数据
    cache.contents = {};
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      // 还是不行就只在内存里保持
    }
  }
}

export function resetDb(): Db {
  cache = buildSeed(Date.now());
  persist();
  return cache;
}

export function findProject(db: Db, name: string) {
  return db.projects.find((project) => project.name === name) ?? null;
}

export function shareStatus(share: ShareLink, now = Date.now()): "active" | "expired" | "revoked" {
  if (share.revokedAt !== null) return "revoked";
  if (share.expiresAt !== null && share.expiresAt <= now) return "expired";
  return "active";
}
