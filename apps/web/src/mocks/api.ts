/* 演示用的接口实现：带一点延迟和可中断的上传进度，行为尽量贴近真实服务端。 */

import type {
  ApiKey,
  Artifact,
  ArtifactDetail,
  ArtifactFile,
  ArtifactSummary,
  AuditCategory,
  Comment,
  Facets,
  FileKind,
  LibraryMeta,
  Limits,
  ListParams,
  ListResult,
  ProgressEvent,
  Role,
  ShareLink,
  UploadFileInput,
  User,
} from "@/lib/types";
import { ApiError, type ApiClient } from "@/api/client";
import { AUDIT_CATEGORIES, categoryOf } from "@/lib/audit";
import { clamp, formatBytes, randomId, sleep } from "@/lib/utils";
import { isTextLike } from "@/lib/file-kind";
import {
  DEFAULT_LIMITS,
  STORAGE_QUOTA,
  findProject,
  getDb,
  keyPrefix,
  persist,
  recordAudit,
  shareStatus,
  type AnyContent,
  type Db,
  type StoredContent,
} from "./db";
import { contents } from "./contents";
import { currentUser, signIn, signOut } from "./session";

/** 演示账号的统一密码 */
export const DEMO_PASSWORD = "artkeep";

const DAY = 86_400_000;
const RANGE_MS = { day: DAY, week: 7 * DAY, month: 30 * DAY, all: Infinity } as const;
const encoder = new TextEncoder();
const LIMIT_LABEL: Record<keyof Limits, string> = { maxFileSize: "单个文件上限", maxVersionSize: "单个版本上限", maxFilesPerVersion: "每个版本文件数上限" };

const wait = (base = 140, spread = 220) => sleep(base + Math.random() * spread);
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{2,19}$/;
const ROLE_LABEL: Record<Role, string> = { admin: "管理员", member: "成员" };
const clone = <T,>(value: T): T => structuredClone(value);

function requireUser(): User {
  const user = currentUser();
  if (!user) throw new ApiError(401, "尚未登录", "unauthorized");
  return user;
}

function requireAdmin(): User {
  const user = requireUser();
  if (user.role !== "admin") throw new ApiError(403, "只有管理员能做这个操作", "forbidden");
  return user;
}

function notFound(): never {
  throw new ApiError(404, "工件不存在或已被删除", "not_found");
}

function resolveContent(contentId: string | null | undefined): AnyContent | null {
  if (!contentId) return null;
  return contents[contentId] ?? getDb().contents[contentId] ?? null;
}

function userName(db: Db, id: string): string {
  return db.users.find((user) => user.id === id)?.name ?? "已删除的成员";
}

function snippetOf(main: ArtifactFile | undefined): string | null {
  if (!main?.contentId || !isTextLike(main.kind)) return null;
  const content = resolveContent(main.contentId);
  if (!content || (content.kind !== "text" && content.kind !== "html")) return null;
  const text = content.kind === "text" ? content.text : content.html;
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .slice(0, 16)
    .join("\n");
}

function summarize(db: Db, artifact: Artifact): ArtifactSummary {
  const latest = artifact.versions[artifact.versions.length - 1];
  const main = latest?.files.find((file) => file.path === latest.mainPath) ?? latest?.files[0];
  return {
    id: artifact.id,
    title: artifact.title,
    description: artifact.description,
    tags: artifact.tags,
    projectId: artifact.projectId,
    projectName: artifact.projectId ? (db.projects.find((project) => project.id === artifact.projectId)?.name ?? null) : null,
    createdById: artifact.createdById,
    creatorName: userName(db, artifact.createdById),
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt,
    latestVersion: latest?.number ?? 0,
    versionCount: artifact.versions.length,
    fileCount: latest?.files.length ?? 0,
    size: latest?.files.reduce((sum, file) => sum + file.size, 0) ?? 0,
    mainKind: main?.kind ?? "other",
    mainPath: main?.path ?? "",
    commentCount: db.comments.filter((comment) => comment.artifactId === artifact.id).length,
    activeShareCount: db.shares.filter((share) => share.artifactId === artifact.id && shareStatus(share) === "active").length,
    snippet: snippetOf(main),
    mainContentId: main?.contentId ?? null,
  };
}

function matches(artifact: Artifact, q: string): boolean {
  if (!q) return true;
  const haystack = [artifact.title, artifact.description, artifact.id, ...artifact.tags].join("\n").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

function facetOf<T>(items: T[], key: (item: T) => string): { value: T; count: number }[] {
  const map = new Map<string, { value: T; count: number }>();
  for (const item of items) {
    const id = key(item);
    const entry = map.get(id);
    if (entry) entry.count += 1;
    else map.set(id, { value: item, count: 1 });
  }
  return [...map.values()];
}

async function simulateUpload(files: UploadFileInput[], onProgress?: (event: ProgressEvent) => void, signal?: AbortSignal) {
  const aborted = () => {
    if (signal?.aborted) throw new ApiError(0, "已取消上传", "aborted");
  };
  if (!onProgress) {
    await sleep(clamp(500 + files.length * 60, 500, 1800));
    aborted();
    return;
  }
  for (let index = 0; index < files.length; index += 1) {
    const duration = clamp(280 + files[index].size / 22_000, 280, 1500);
    const started = performance.now();
    for (;;) {
      aborted();
      const t = Math.min(1, (performance.now() - started) / duration);
      onProgress({ index, fileProgress: t, totalProgress: (index + t) / files.length, phase: "uploading" });
      if (t >= 1) break;
      await sleep(40);
    }
  }
  onProgress({ index: files.length - 1, fileProgress: 1, totalProgress: 1, phase: "processing" });
  await sleep(650);
  aborted();
  onProgress({ index: files.length - 1, fileProgress: 1, totalProgress: 1, phase: "done" });
}

function validateUpload(files: UploadFileInput[], limits: Limits = DEFAULT_LIMITS) {
  if (files.length === 0) throw new ApiError(400, "至少需要一个文件", "empty");
  if (files.length > limits.maxFilesPerVersion) {
    throw new ApiError(413, `文件数量超过上限（每个版本最多 ${limits.maxFilesPerVersion} 个）`, "too_many_files");
  }
  const oversized = files.find((file) => file.size > limits.maxFileSize);
  if (oversized) throw new ApiError(413, `「${oversized.path}」超过单个文件 ${formatBytes(limits.maxFileSize)} 的上限`, "file_too_large");
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > limits.maxVersionSize) {
    throw new ApiError(413, `这个版本的文件总大小超过 ${formatBytes(limits.maxVersionSize)} 的上限`, "version_too_large");
  }
}

/** 添加成员：校验之后写进库，不发审计（调用方按来源写不同的说法） */
function insertMember(db: Db, input: { name: string; handle: string; password: string; role: Role }): User {
  const name = input.name.trim();
  const handle = input.handle.trim().toLowerCase();
  if (!name || name.length > 20) throw new ApiError(400, "姓名需要 1 到 20 个字", "bad_name");
  if (!HANDLE_RE.test(handle)) {
    throw new ApiError(400, "用户名是 3 到 20 位小写字母、数字或连字符，以字母或数字开头", "bad_handle");
  }
  if (db.users.some((user) => user.handle.toLowerCase() === handle)) {
    throw new ApiError(409, `用户名 ${handle} 已经被占用`, "handle_taken");
  }
  if (input.password.length < 8) throw new ApiError(400, "密码至少 8 位", "bad_password");
  const user: User = {
    id: `u-${randomId(8)}`,
    name,
    handle,
    role: input.role,
    status: "active",
    createdAt: Date.now(),
    lastSeenAt: null,
  };
  db.users.push(user);
  db.credentials[user.id] = input.password;
  return user;
}

/** 除了这个人之外，还有几个在用的管理员 */
const otherActiveAdmins = (db: Db, userId: string) =>
  db.users.filter((user) => user.id !== userId && user.role === "admin" && user.status === "active").length;

function formatLimit(field: keyof Limits, value: number): string {
  return field === "maxFilesPerVersion" ? `${value} 个文件` : formatBytes(value);
}

/** 打开一条分享链接：状态不对或口令不对都在这里拦下 */
function openShare(token: string, passphrase: string | null) {
  const db = getDb();
  const share = db.shares.find((item) => item.token === token);
  if (!share) throw new ApiError(404, "这条链接不存在", "not_found");
  const status = shareStatus(share);
  if (status === "revoked") throw new ApiError(410, "链接已撤回", "revoked");
  if (status === "expired") throw new ApiError(410, "链接已失效", "expired");
  const artifact = db.artifacts.find((item) => item.id === share.artifactId);
  if (!artifact?.versions.length) throw new ApiError(404, "分享的内容已经被删除", "not_found");
  if (share.passphrase && share.passphrase !== passphrase) {
    throw new ApiError(
      passphrase ? 401 : 403,
      passphrase ? "口令不对" : "这条链接需要口令",
      passphrase ? "invalid_passphrase" : "passphrase_required",
    );
  }
  return { db, share, artifact };
}

/** 把上传的文件记成版本里的文件，能预览的内容顺手存下来 */
function toArtifactFiles(db: Db, artifactId: string, number: number, files: UploadFileInput[]): ArtifactFile[] {
  return [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file) => {
      let contentId: string | null = null;
      let stored: StoredContent | null = null;
      if (file.text !== undefined && encoder.encode(file.text).length <= 512 * 1024) {
        stored = file.kind === "html" ? { kind: "html", html: file.text } : { kind: "text", text: file.text };
      } else if (file.dataUrl && file.dataUrl.length <= 1_500_000) {
        stored = { kind: "image", dataUrl: file.dataUrl };
      }
      if (stored) {
        contentId = `up:${randomId(10)}`;
        db.contents[contentId] = stored;
      }
      return {
        id: `${artifactId}-v${number}/${file.path}`,
        path: file.path,
        size: file.size,
        kind: file.kind,
        contentType: file.contentType,
        contentId,
      };
    });
}

function uniqueArtifactId(db: Db): string {
  for (;;) {
    const id = randomId(6);
    if (!db.artifacts.some((artifact) => artifact.id === id)) return id;
  }
}

export const mockApi: ApiClient = {
  async getSession() {
    return currentUser();
  },

  async getAuthOptions() {
    return { publicSignup: getDb().settings.publicSignup };
  },

  async login({ handle, password }) {
    await wait(450, 250);
    const db = getDb();
    const key = handle.trim().toLowerCase();
    const user = db.users.find((item) => item.handle.toLowerCase() === key || item.name === handle.trim());
    // 种子账号统一用演示密码，管理员添加的账号用各自的密码
    if (!user || password !== (db.credentials[user.id] ?? DEMO_PASSWORD)) {
      throw new ApiError(401, "用户名或密码不正确", "invalid_credentials");
    }
    if (user.status === "disabled") throw new ApiError(403, "这个账号已停用，请联系管理员", "disabled");
    user.lastSeenAt = Date.now();
    recordAudit(db, { userId: user.id, action: "login", title: user.name, detail: "登录" });
    persist();
    return clone(signIn(user.id));
  },

  async signUp({ name, handle, password }) {
    await wait(450, 250);
    const db = getDb();
    if (!db.settings.publicSignup) throw new ApiError(403, "管理员关闭了公开注册，请联系管理员添加账号", "signup_closed");
    const user = insertMember(db, { name, handle, password, role: "member" });
    recordAudit(db, { userId: user.id, action: "member", title: user.name, detail: "通过公开注册加入" });
    persist();
    return clone(signIn(user.id));
  },

  async logout() {
    signOut();
  },

  async getMeta() {
    await wait();
    const db = getDb();
    const tagCounts = new Map<string, number>();
    for (const artifact of db.artifacts) {
      for (const tag of artifact.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    return {
      limits: { ...db.settings.limits },
      stats: {
        artifacts: db.artifacts.length,
        versions: db.artifacts.reduce((sum, artifact) => sum + artifact.versions.length, 0),
        projects: db.projects.length,
        bytes: db.artifacts.reduce(
          (sum, artifact) =>
            sum + (artifact.versions[artifact.versions.length - 1]?.files.reduce((total, file) => total + file.size, 0) ?? 0),
          0,
        ),
      },
      users: clone(db.users),
      projects: db.projects.map((project) => ({ id: project.id, name: project.name })).sort((a, b) => a.name.localeCompare(b.name)),
      tags: [...tagCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    } satisfies LibraryMeta;
  },

  async listArtifacts(raw: ListParams): Promise<ListResult> {
    await wait();
    const db = getDb();
    const q = raw.q?.trim() ?? "";
    const now = Date.now();
    const rangeMs = RANGE_MS[raw.range ?? "all"] ?? Infinity;
    const base = db.artifacts.filter(
      (artifact) => matches(artifact, q) && now - artifact.updatedAt <= rangeMs,
    );

    const facets: Facets = {
      projects: facetOf(base, (a) => a.projectId ?? "")
        .sort((a, b) => b.count - a.count)
        .map(({ value, count }) => ({ id: value.projectId, name: value.projectId ? db.projects.find((p) => p.id === value.projectId)?.name ?? "已删除的项目" : "未归入项目", count })),
      creators: facetOf(base, (a) => a.createdById)
        .sort((a, b) => b.count - a.count)
        .map(({ value, count }) => ({ id: value.createdById, name: userName(db, value.createdById), count })),
      kinds: facetOf(base, (a) => summarize(db, a).mainKind)
        .sort((a, b) => b.count - a.count)
        .map(({ value, count }) => ({ kind: summarize(db, value).mainKind, count })),
    };

    const filtered = base.filter((artifact) => {
      const summary = summarize(db, artifact);
      if (raw.projectId !== undefined && raw.projectId !== "") {
        if (raw.projectId === "none" ? artifact.projectId !== null : artifact.projectId !== raw.projectId) return false;
      }
      if (raw.creatorId && artifact.createdById !== raw.creatorId) return false;
      if (raw.kinds && raw.kinds.length > 0 && !raw.kinds.includes(summary.mainKind)) return false;
      return true;
    });

    const sorters = {
      updated: (a: Artifact, b: Artifact) => b.updatedAt - a.updatedAt,
      created: (a: Artifact, b: Artifact) => b.createdAt - a.createdAt,
      title: (a: Artifact, b: Artifact) => a.title.localeCompare(b.title, "zh-Hans-CN"),
    } as const;
    filtered.sort(sorters[raw.sort ?? "updated"]);

    const offset = raw.offset ?? 0;
    const limit = raw.limit ?? 30;
    return {
      items: filtered.slice(offset, offset + limit).map((artifact) => summarize(db, artifact)),
      total: filtered.length,
      facets,
    };
  },

  async getArtifact(id): Promise<ArtifactDetail> {
    await wait();
    const db = getDb();
    const artifact = db.artifacts.find((item) => item.id.toLowerCase() === id.toLowerCase());
    if (!artifact) notFound();
    const authors: Record<string, User> = {};
    const note = (userId: string) => {
      const user = db.users.find((item) => item.id === userId);
      if (user) authors[user.id] = { ...user };
    };
    note(artifact.createdById);
    artifact.versions.forEach((version) => note(version.authorId));
    const comments = db.comments.filter((comment) => comment.artifactId === artifact.id);
    comments.forEach((comment) => note(comment.authorId));
    const shares = db.shares.filter((share) => share.artifactId === artifact.id);
    shares.forEach((share) => note(share.createdById));
    return clone({
      artifact,
      projectName: artifact.projectId ? (db.projects.find((project) => project.id === artifact.projectId)?.name ?? null) : null,
      comments: comments.sort((a, b) => b.createdAt - a.createdAt),
      shares: shares.sort((a, b) => b.createdAt - a.createdAt),
      authors,
    });
  },

  async createArtifact(input, onProgress, signal) {
    const user = requireUser();
    validateUpload(input.files, getDb().settings.limits);
    await simulateUpload(input.files, onProgress, signal);
    const db = getDb();
    const now = Date.now();
    const name = input.projectName.trim();
    let projectId: string | null = null;
    if (name) {
      const existing = findProject(db, name);
      if (existing) projectId = existing.id;
      else {
        const project: Db["projects"][number] = { id: `p-${randomId(6)}`, name, createdAt: now };
        db.projects.push(project);
        projectId = project.id;
      }
    }
    const id = uniqueArtifactId(db);
    const artifact: Artifact = {
      id,
      title: input.title.trim(),
      description: input.description.trim(),
      tags: input.tags,
      projectId,
      createdById: user.id,
      createdAt: now,
      updatedAt: now,
      versions: [
        {
          id: `${id}-v1`,
          number: 1,
          message: input.message.trim() || "首次发布",
          createdAt: now,
          authorId: user.id,
          source: "web",
          mainPath: input.mainPath,
          files: toArtifactFiles(db, id, 1, input.files),
        },
      ],
    };
    db.artifacts.unshift(artifact);
    recordAudit(db, {
      userId: user.id,
      action: "publish",
      artifactId: artifact.id,
      title: artifact.title,
      detail: `首次发布 v1 · ${artifact.versions[0].files.length} 个文件 · 网页上传`,
    });
    persist();
    return clone(artifact);
  },

  async appendVersion(artifactId, input, onProgress, signal) {
    const user = requireUser();
    validateUpload(input.files, getDb().settings.limits);
    const artifact = getDb().artifacts.find((item) => item.id.toLowerCase() === artifactId.toLowerCase());
    if (!artifact) notFound();
    await simulateUpload(input.files, onProgress, signal);
    const db = getDb();
    const previous = artifact.versions[artifact.versions.length - 1];
    const number = previous.number + 1;
    const files = toArtifactFiles(db, artifact.id, number, input.files);
    const mainPath =
      input.mainPath && files.some((file) => file.path === input.mainPath)
        ? input.mainPath
        : (files.find((file) => file.path === previous.mainPath)?.path ?? files[0].path);
    artifact.versions.push({
      id: `${artifact.id}-v${number}`,
      number,
      message: input.message.trim() || "追加版本",
      createdAt: Date.now(),
      authorId: user.id,
      source: "web",
      mainPath,
      files,
    });
    artifact.updatedAt = Date.now();
    recordAudit(db, {
      userId: user.id,
      action: "append",
      artifactId: artifact.id,
      title: artifact.title,
      detail: `发布 v${number} · ${input.message.trim() || "追加版本"} · 网页上传`,
    });
    persist();
    return clone(artifact);
  },

  async deleteArtifact(artifactId) {
    requireUser();
    await wait(220, 180);
    const db = getDb();
    const index = db.artifacts.findIndex((item) => item.id.toLowerCase() === artifactId.toLowerCase());
    if (index < 0) notFound();
    const now = Date.now();
    // 删除工件前先撤下它的分享链接
    for (const share of db.shares) {
      if (share.artifactId === db.artifacts[index].id && share.revokedAt === null) share.revokedAt = now;
    }
    db.comments = db.comments.filter((comment) => comment.artifactId !== db.artifacts[index].id);
    const removed = db.artifacts[index];
    recordAudit(db, {
      userId: currentUser()?.id ?? null,
      action: "delete",
      title: removed.title,
      detail: `删除了工件（${removed.versions.length} 个版本、${removed.versions[removed.versions.length - 1].files.length} 个文件）`,
    });
    db.artifacts.splice(index, 1);
    persist();
  },

  async addComment(artifactId, input) {
    const user = requireUser();
    await wait(160, 160);
    const db = getDb();
    const artifact = db.artifacts.find((item) => item.id.toLowerCase() === artifactId.toLowerCase());
    if (!artifact) notFound();
    const body = input.body.trim();
    if (!body) throw new ApiError(400, "评论内容不能为空", "empty");
    if (!artifact.versions.some((version) => version.number === input.versionNumber)) {
      throw new ApiError(400, "评论针对的版本不存在", "bad_version");
    }
    const comment: Comment = {
      id: `${artifact.id}-c${randomId(8)}`,
      artifactId: artifact.id,
      versionNumber: input.versionNumber,
      authorId: user.id,
      byAgent: false,
      body,
      createdAt: Date.now(),
    };
    db.comments.push(comment);
    persist();
    return clone(comment);
  },

  async deleteComment(artifactId, commentId) {
    const user = requireUser();
    await wait(120, 100);
    const db = getDb();
    const index = db.comments.findIndex((comment) => comment.artifactId === artifactId && comment.id === commentId);
    if (index < 0) throw new ApiError(404, "评论不存在", "not_found");
    const comment = db.comments[index];
    if (comment.authorId !== user.id && user.role !== "admin") {
      throw new ApiError(403, "只能删除自己的评论", "forbidden");
    }
    db.comments.splice(index, 1);
    persist();
  },

  async createShare(artifactId, input) {
    const user = requireUser();
    await wait(200, 180);
    const db = getDb();
    const artifact = db.artifacts.find((item) => item.id.toLowerCase() === artifactId.toLowerCase());
    if (!artifact) notFound();
    const now = Date.now();
    const share: ShareLink = {
      id: `${artifact.id}-s${randomId(8)}`,
      artifactId: artifact.id,
      createdById: user.id,
      createdAt: now,
      expiresAt: input.expiresDays ? now + input.expiresDays * DAY : null,
      passphrase: input.passphrase?.trim() || null,
      revokedAt: null,
      visitCount: 0,
      lastVisitedAt: null,
      token: randomId(8),
      allowDownload: input.allowDownload,
    };
    db.shares.unshift(share);
    recordAudit(db, {
      userId: user.id,
      action: "share",
      artifactId: artifact.id,
      title: artifact.title,
      detail: share.passphrase ? "创建了带口令的分享链接" : input.allowDownload ? "创建了分享链接，允许下载" : "创建了分享链接，只能在线查看",
    });
    persist();
    return clone(share);
  },

  async revokeShare(artifactId, shareId) {
    const user = requireUser();
    await wait(140, 120);
    const db = getDb();
    const share = db.shares.find((item) => item.artifactId === artifactId && item.id === shareId);
    if (!share) throw new ApiError(404, "分享链接不存在", "not_found");
    share.revokedAt = Date.now();
    recordAudit(db, {
      userId: user.id,
      action: "unshare",
      artifactId,
      title: db.artifacts.find((item) => item.id === artifactId)?.title ?? "已删除的工件",
      detail: "撤回了分享链接",
    });
    persist();
    return clone(share);
  },

  /* ---------- 管理后台 ---------- */

  async listMembers() {
    requireAdmin();
    await wait();
    const db = getDb();
    return clone(
      db.users
        .map((user) => ({
          ...user,
          artifactCount: db.artifacts.filter((artifact) => artifact.createdById === user.id).length,
          activeKeyCount: db.apiKeys.filter((key) => key.ownerId === user.id && key.revokedAt === null).length,
        }))
        .sort((a, b) => a.createdAt - b.createdAt),
    );
  },

  async createMember(input) {
    requireAdmin();
    await wait(300, 200);
    const db = getDb();
    const user = insertMember(db, input);
    recordAudit(db, {
      userId: currentUser()?.id ?? null,
      action: "member",
      title: user.name,
      detail: `添加了成员「${user.name}」，角色：${ROLE_LABEL[input.role]}`,
    });
    persist();
    return clone(user);
  },

  async updateMember(id, patch) {
    const me = requireAdmin();
    await wait(200, 160);
    const db = getDb();
    const user = db.users.find((item) => item.id === id);
    if (!user) throw new ApiError(404, "成员不存在", "not_found");
    if (user.id === me.id && (patch.role === "member" || patch.status === "disabled")) {
      throw new ApiError(400, "不能改动自己的角色，也不能停用自己", "self");
    }
    const changes: string[] = [];
    if (patch.role && patch.role !== user.role) {
      const stayingAdmin = patch.role === "admin" || user.status !== "active";
      if (!stayingAdmin && otherActiveAdmins(db, user.id) === 0) {
        throw new ApiError(400, "至少要保留一位在用的管理员", "last_admin");
      }
      changes.push(`把「${user.name}」${patch.role === "admin" ? "设为管理员" : "改为成员"}`);
      user.role = patch.role;
    }
    if (patch.status && patch.status !== user.status) {
      if (patch.status === "disabled" && user.role === "admin" && otherActiveAdmins(db, user.id) === 0) {
        throw new ApiError(400, "至少要保留一位在用的管理员", "last_admin");
      }
      changes.push(`${patch.status === "disabled" ? "停用" : "重新启用"}了成员「${user.name}」`);
      user.status = patch.status;
    }
    if (changes.length > 0) {
      recordAudit(db, { userId: me.id, action: "member", title: user.name, detail: changes.join("；") });
      persist();
    }
    return clone(user);
  },

  async listApiKeys() {
    requireAdmin();
    await wait();
    return clone([...getDb().apiKeys].sort((a, b) => b.createdAt - a.createdAt));
  },

  async createApiKey({ name, ownerId, scopes, expiresDays }) {
    const me = requireAdmin();
    await wait(300, 200);
    const db = getDb();
    const label = name.trim();
    const owner = db.users.find((user) => user.id === ownerId);
    if (!label || label.length > 30) throw new ApiError(400, "名称需要 1 到 30 个字", "bad_name");
    if (!owner) throw new ApiError(400, "要选一位所有者", "bad_owner");
    if (owner.status !== "active") throw new ApiError(400, "不能给已停用的成员创建密钥", "owner_disabled");
    const unique = [...new Set(scopes)];
    if (unique.length === 0) throw new ApiError(400, "至少选一项权限", "bad_scopes");
    const now = Date.now();
    const secret = `artkeep_ak_${randomId(30)}`;
    const key: ApiKey = {
      id: `k-${randomId(8)}`,
      name: label,
      ownerId,
      scopes: unique,
      createdAt: now,
      expiresAt: expiresDays ? now + expiresDays * DAY : null,
      lastUsedAt: null,
      revokedAt: null,
      prefix: keyPrefix(secret),
    };
    db.apiKeys.unshift(key);
    recordAudit(db, { userId: me.id, action: "key", title: key.name, detail: `为「${owner.name}」创建了密钥「${key.name}」` });
    persist();
    return { key: clone(key), secret };
  },

  async revokeApiKey(id) {
    const me = requireAdmin();
    await wait(160, 120);
    const db = getDb();
    const key = db.apiKeys.find((item) => item.id === id);
    if (!key) throw new ApiError(404, "密钥不存在", "not_found");
    if (key.revokedAt === null) {
      key.revokedAt = Date.now();
      const owner = db.users.find((user) => user.id === key.ownerId);
      recordAudit(db, { userId: me.id, action: "key", title: key.name, detail: `吊销了「${owner?.name ?? "已删除的成员"}」的密钥「${key.name}」` });
      persist();
    }
    return clone(key);
  },

  async getSettings() {
    requireAdmin();
    await wait();
    return clone(getDb().settings);
  },

  async updateSettings(patch) {
    const me = requireAdmin();
    await wait(240, 180);
    const db = getDb();
    const changes: string[] = [];
    if (patch.publicSignup !== undefined && patch.publicSignup !== db.settings.publicSignup) {
      db.settings.publicSignup = patch.publicSignup;
      changes.push(patch.publicSignup ? "打开了公开注册" : "关闭了公开注册");
    }
    if (patch.limits) {
      const next: Limits = { ...db.settings.limits };
      for (const field of ["maxFileSize", "maxVersionSize", "maxFilesPerVersion"] as const) {
        const value = Math.floor(Number(patch.limits[field]));
        if (!Number.isFinite(value) || value <= 0) throw new ApiError(400, "上传限制必须是大于 0 的整数", "bad_limits");
        if (value !== next[field]) {
          changes.push(`${LIMIT_LABEL[field]} ${formatLimit(field, next[field])} → ${formatLimit(field, value)}`);
          next[field] = value;
        }
      }
      db.settings.limits = next;
    }
    if (changes.length > 0) {
      recordAudit(db, { userId: me.id, action: "settings", title: "系统设置", detail: changes.join("；") });
      persist();
    }
    return clone(db.settings);
  },

  async getStorageUsage() {
    requireAdmin();
    await wait();
    const db = getDb();
    const byProject = new Map<string, { id: string | null; name: string; bytes: number }>();
    const byKind = new Map<FileKind, number>();
    let usedBytes = 0;
    let versions = 0;
    let files = 0;
    for (const artifact of db.artifacts) {
      let artifactBytes = 0;
      for (const version of artifact.versions) {
        versions += 1;
        for (const file of version.files) {
          files += 1;
          artifactBytes += file.size;
          byKind.set(file.kind, (byKind.get(file.kind) ?? 0) + file.size);
        }
      }
      usedBytes += artifactBytes;
      const key = artifact.projectId ?? "";
      const entry = byProject.get(key) ?? {
        id: artifact.projectId,
        name: artifact.projectId ? (db.projects.find((project) => project.id === artifact.projectId)?.name ?? "已删除的项目") : "未归入项目",
        bytes: 0,
      };
      entry.bytes += artifactBytes;
      byProject.set(key, entry);
    }
    return {
      usedBytes,
      quotaBytes: STORAGE_QUOTA,
      versions,
      files,
      byProject: [...byProject.values()].sort((a, b) => b.bytes - a.bytes),
      byKind: [...byKind.entries()]
        .map(([kind, bytes]) => ({ kind, bytes }))
        .sort((a, b) => b.bytes - a.bytes),
    };
  },

  async listAudit(raw) {
    requireAdmin();
    await wait();
    const db = getDb();
    const counts = {} as Record<AuditCategory, number>;
    for (const category of AUDIT_CATEGORIES) counts[category] = 0;
    for (const entry of db.audit) counts[categoryOf(entry.action)] += 1;
    const q = raw.q?.trim().toLowerCase() ?? "";
    const filtered = db.audit.filter((entry) => {
      if (raw.category && categoryOf(entry.action) !== raw.category) return false;
      if (raw.userId && entry.userId !== raw.userId) return false;
      if (q) {
        const actor = entry.userId ? userName(db, entry.userId) : "系统";
        if (!`${entry.title} ${entry.detail} ${actor}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const offset = raw.offset ?? 0;
    const limit = raw.limit ?? 30;
    return clone({ items: filtered.slice(offset, offset + limit), total: filtered.length, counts });
  },

  /* ---------- 公开分享页 ---------- */

  async getShared(token, passphrase = null) {
    await wait(160, 140);
    const { db, share, artifact } = openShare(token, passphrase);
    share.visitCount += 1;
    share.lastVisitedAt = Date.now();
    persist();
    const latest = artifact.versions[artifact.versions.length - 1];
    return clone({
      artifact: { ...artifact, versions: [latest] },
      creatorName: userName(db, artifact.createdById),
      allowDownload: share.allowDownload,
      expiresAt: share.expiresAt,
    });
  },

  async getSharedContent(token, passphrase, contentId) {
    await sleep(30 + Math.random() * 70);
    const { artifact } = openShare(token, passphrase);
    const latest = artifact.versions[artifact.versions.length - 1];
    if (!latest.files.some((file) => file.contentId === contentId)) throw new ApiError(403, "这个文件不在分享范围内", "forbidden");
    return clone(resolveContent(contentId));
  },

  async getContent(contentId) {
    await sleep(30 + Math.random() * 70);
    return clone(resolveContent(contentId));
  },
};

export function shareUrl(share: Pick<ShareLink, "token">): string {
  return `${window.location.origin}/s/${share.token}`;
}

