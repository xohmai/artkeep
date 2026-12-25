/* 工件：发布、追加版本、列表、详情、删除、评论。
   HTTP 接口、以后的 HTTP MCP 和 CLI 共用的就是这一份实现和这一套权限。 */

import { ApiError, DAY, VISIBILITIES, VISIBILITY_LABEL, formatBytes, isTextLike, randomId } from "@artkeep/contract";
import type {
  Artifact,
  ArtifactDetail,
  ArtifactFile,
  ArtifactSummary,
  ArtifactVersion,
  Comment,
  Facets,
  FileKind,
  Limits,
  ListParams,
  ListResult,
  PublishSource,
  TimeRange,
  User,
  Visibility,
} from "@artkeep/contract/types";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { artifacts, comments, files, projects, shares, users, versions } from "../db/schema.ts";
import type { ArtifactRow, CommentRow, FileRow, VersionRow } from "../db/schema.ts";
import type { Executor } from "../db/index.ts";
import { now, type AppContext } from "./context.ts";
import { recordAudit } from "./audit.ts";
import { assertCanViewArtifact, canDeleteArtifact, canDeleteComment, canManageArtifact, requireScope } from "./policy.ts";
import { toComment, toShare, toUser } from "./serialize.ts";
import type { Actor } from "./auth.ts";
import { getLimits, getSettings } from "./settings.ts";
import { asObject, asString, bad, optionalNumber, optionalString } from "../lib/validate.ts";
import { cleanRelativePath } from "../lib/paths.ts";

const RANGE_MS: Record<TimeRange, number> = { day: DAY, week: 7 * DAY, month: 30 * DAY, all: Infinity };
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;
const SOURCE_LABEL: Record<PublishSource, string> = { web: "网页上传", cli: "CLI", mcp: "MCP" };
/** 没指定主文件时按这个顺序挑：文档类优先，代码和数据靠后 */
const KIND_PRIORITY: FileKind[] = ["markdown", "pdf", "docx", "xlsx", "pptx", "html", "image", "csv", "json", "text", "code", "video", "audio", "other"];
const TITLE_COLLATOR = new Intl.Collator("zh-Hans-CN");

/** 文件在版本里的顺序：按路径排，同一批次里保持稳定 */
const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);

/** 上传时已经落到暂存目录的文件 */
export interface StagedFile {
  /** 清洗过的相对路径 */
  path: string;
  /** 暂存文件的位置 */
  tempPath: string;
  size: number;
  sha256: string;
  kind: FileKind;
  contentType: string;
  /** 文本类文件开头最多 4 KB 的内容，用来生成列表上的摘要 */
  head?: Buffer;
}

export interface PublishMeta {
  title: string;
  description: string;
  tags: string[];
  /** 空字符串表示不归入项目 */
  projectName: string;
  /** null 表示沿用站点的默认可见范围 */
  visibility: Visibility | null;
  mainPath: string | null;
  message: string;
  source: PublishSource;
  /** 追加版本时可以带上：线上版本和它对不上就拒绝 */
  baseline: number | null;
}

function parseTitle(raw: unknown): string {
  const title = typeof raw === "string" ? raw.trim() : "";
  if (!title || title.length > 120) throw new ApiError(400, "标题需要 1 到 120 个字", "bad_title");
  return title;
}

function parseDescription(raw: unknown): string {
  const description = (optionalString(raw, "描述") ?? "").trim();
  if (description.length > 500) throw new ApiError(400, "描述最多 500 个字", "bad_description");
  return description;
}

function parseTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw bad("标签要是一个数组");
  if (raw.length > 8) throw new ApiError(400, "标签最多 8 个", "bad_tags");
  const tags: string[] = [];
  for (const item of raw) {
    const tag = asString(item, "标签").trim().replace(/^#/, "").slice(0, 20);
    if (tag && !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags;
}

function parseProjectName(raw: unknown): string {
  const projectName = (optionalString(raw, "项目名") ?? "").trim();
  if (projectName.length > 60) throw new ApiError(400, "项目名最多 60 个字", "bad_project");
  return projectName;
}

function parseVisibility(raw: unknown): Visibility {
  if (typeof raw !== "string" || !(VISIBILITIES as readonly string[]).includes(raw)) {
    throw new ApiError(400, "可见范围只能是 private 或 team", "bad_visibility");
  }
  return raw as Visibility;
}

/** 检查发布信息。字段和限制跟网页发布页保持一致。
    新建工件时标题、描述、标签、项目都要有（或留空）；追加版本只看发布说明、主文件和基线 */
export function parsePublishMeta(value: unknown, actor: Actor, mode: "create" | "append"): PublishMeta {
  const body = asObject(value, "发布信息");
  const requestedMain = (optionalString(body.mainPath, "主文件") ?? "").trim();
  const message = (optionalString(body.message, "发布说明") ?? "").trim();
  if (message.length > 1000) throw new ApiError(400, "发布说明最多 1000 个字", "bad_message");
  // 网页登录一律算网页上传；拿密钥进来的可以自报是 CLI 还是 MCP
  const source: PublishSource = actor.kind === "session" ? "web" : body.source === "mcp" ? "mcp" : "cli";
  const baseline = optionalNumber(body.baseline, "基线版本");
  if (baseline !== undefined && (!Number.isInteger(baseline) || baseline < 1)) throw bad("基线版本要是从 1 开始的整数");
  const common = { mainPath: requestedMain ? cleanRelativePath(requestedMain) : null, message, source, baseline: baseline ?? null };
  if (mode === "append") return { title: "", description: "", tags: [], projectName: "", visibility: null, ...common };

  const title = parseTitle(body.title);
  const description = parseDescription(body.description);
  const tags = parseTags(body.tags ?? []);
  const projectName = parseProjectName(body.projectName);
  let visibility: Visibility | null = null;
  if (body.visibility !== undefined && body.visibility !== null && body.visibility !== "") {
    visibility = parseVisibility(body.visibility);
  }
  return { title, description, tags, projectName, visibility, ...common };
}

/** 按限制核对这批文件。上传时是一边收一边查的，这里是入库前的最后一道 */
export function assertWithinLimits(sorted: StagedFile[], limits: Limits): void {
  if (sorted.length === 0) throw new ApiError(400, "至少需要一个文件", "empty");
  if (sorted.length > limits.maxFilesPerVersion) {
    throw new ApiError(413, `文件数量超过上限（每个版本最多 ${limits.maxFilesPerVersion} 个）`, "too_many_files");
  }
  const oversized = sorted.find((file) => file.size > limits.maxFileSize);
  if (oversized) throw new ApiError(413, `「${oversized.path}」超过单个文件 ${formatBytes(limits.maxFileSize)} 的上限`, "file_too_large");
  const total = sorted.reduce((sum, file) => sum + file.size, 0);
  if (total > limits.maxVersionSize) {
    throw new ApiError(413, `这个版本的文件总大小超过 ${formatBytes(limits.maxVersionSize)} 的上限`, "version_too_large");
  }
}

function snippetOf(file: StagedFile): string | null {
  if (!file.head || !isTextLike(file.kind)) return null;
  return file.head
    .toString("utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .slice(0, 16)
    .join("\n");
}

function resolveMainPath(requested: string | null, sorted: StagedFile[], previous: string | null): string {
  if (requested !== null) {
    if (!sorted.some((file) => file.path === requested)) {
      throw new ApiError(400, `主文件「${requested}」不在这次发布的文件里`, "bad_main_path");
    }
    return requested;
  }
  // 追加版本时沿用上一次的主文件；这次没带这个文件的话重新挑一个
  if (previous !== null && sorted.some((file) => file.path === previous)) return previous;
  const rank = (file: StagedFile) => {
    const index = KIND_PRIORITY.indexOf(file.kind);
    return index === -1 ? KIND_PRIORITY.length : index;
  };
  return [...sorted].sort((a, b) => rank(a) - rank(b) || byPath(a, b))[0].path;
}

function resolveProject(db: Executor, at: number, name: string): string | null {
  if (!name) return null;
  const existing = db.select({ id: projects.id }).from(projects).where(eq(projects.name, name)).get();
  if (existing) return existing.id;
  const id = `p-${randomId(6)}`;
  db.insert(projects).values({ id, name, createdAt: at }).run();
  return id;
}

/** 没有工件的项目不再保留 */
function pruneEmptyProject(db: Executor, projectId: string | null): void {
  if (projectId === null) return;
  const left = db.select({ id: artifacts.id }).from(artifacts).where(eq(artifacts.projectId, projectId)).limit(1).all();
  if (left.length === 0) db.delete(projects).where(eq(projects.id, projectId)).run();
}

function uniqueArtifactId(db: Executor): string {
  for (;;) {
    const id = randomId(6);
    if (!db.select({ id: artifacts.id }).from(artifacts).where(eq(artifacts.id, id)).get()) return id;
  }
}

function requireArtifact(db: Executor, id: string): ArtifactRow {
  const row = db.select().from(artifacts).where(eq(artifacts.id, id.trim().toLowerCase())).get();
  if (!row) throw new ApiError(404, "工件不存在或已被删除", "not_found");
  return row;
}

/* ---------- 行转成接口返回的结构 ---------- */

function toArtifactFile(row: FileRow): ArtifactFile {
  return {
    id: row.id,
    path: row.path,
    size: row.size,
    kind: row.kind,
    contentType: row.contentType,
    contentId: row.id,
    sha256: row.sha256,
  };
}

function toArtifactVersion(version: VersionRow, fileRows: FileRow[]): ArtifactVersion {
  return {
    id: version.id,
    number: version.number,
    message: version.message,
    createdAt: version.createdAt,
    authorId: version.authorId,
    source: version.source,
    mainPath: version.mainPath,
    files: [...fileRows].sort(byPath).map(toArtifactFile),
  };
}

function loadArtifact(db: Executor, row: ArtifactRow): Artifact {
  const versionRows = db.select().from(versions).where(eq(versions.artifactId, row.id)).orderBy(asc(versions.number)).all();
  const fileRows = db.select().from(files).where(eq(files.artifactId, row.id)).all();
  const filesByVersion = new Map<string, FileRow[]>();
  for (const file of fileRows) {
    const list = filesByVersion.get(file.versionId);
    if (list) list.push(file);
    else filesByVersion.set(file.versionId, [file]);
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    tags: [...row.tags],
    projectId: row.projectId,
    visibility: row.visibility,
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    versions: versionRows.map((version) => toArtifactVersion(version, filesByVersion.get(version.id) ?? [])),
  };
}

/* ---------- 写入 ---------- */

/** 把暂存的文件挪进版本目录，返回对应的文件记录。挪完之后如果入库失败，调用方要删掉这个版本的目录 */
function placeFiles(ctx: AppContext, artifactId: string, number: number, sorted: StagedFile[]): FileRow[] {
  return sorted.map((file) => {
    const row: FileRow = {
      id: `f-${randomId(12)}`,
      versionId: `${artifactId}-v${number}`,
      artifactId,
      versionNumber: number,
      path: file.path,
      size: file.size,
      kind: file.kind,
      contentType: file.contentType,
      sha256: file.sha256,
    };
    ctx.storage.commit({ artifactId, versionNumber: number, path: file.path }, file.tempPath);
    return row;
  });
}

function insertVersion(
  db: Executor,
  input: { artifactId: string; authorId: string; number: number; message: string; source: PublishSource; mainPath: string; createdAt: number },
  fileRows: FileRow[],
): void {
  db.insert(versions)
    .values({
      id: `${input.artifactId}-v${input.number}`,
      artifactId: input.artifactId,
      number: input.number,
      message: input.message,
      createdAt: input.createdAt,
      authorId: input.authorId,
      source: input.source,
      mainPath: input.mainPath,
    })
    .run();
  db.insert(files).values(fileRows).run();
}

/** 最新版本在工件行上的汇总列 */
function summaryOf(fileRows: FileRow[], mainPath: string) {
  const main = fileRows.find((file) => file.path === mainPath) ?? fileRows[0];
  return {
    fileCount: fileRows.length,
    size: fileRows.reduce((sum, file) => sum + file.size, 0),
    mainKind: main.kind,
    mainPath: main.path,
    mainFileId: main.id,
  };
}

/** 新建工件并发第一个版本 */
export function publish(ctx: AppContext, actor: Actor, meta: PublishMeta, staged: StagedFile[]): Artifact {
  const user = requireScope(actor, "publish");
  const sorted = [...staged].sort(byPath);
  assertWithinLimits(sorted, getLimits(ctx.db));
  const mainPath = resolveMainPath(meta.mainPath, sorted, null);
  const id = uniqueArtifactId(ctx.db);
  try {
    return ctx.db.transaction((tx) => {
      const at = now(ctx);
      const fileRows = placeFiles(ctx, id, 1, sorted);
      const main = sorted.find((file) => file.path === mainPath) ?? sorted[0];
      const visibility = meta.visibility ?? getSettings(tx).defaultVisibility;
      const row: ArtifactRow = {
        id,
        title: meta.title,
        description: meta.description,
        tags: meta.tags,
        projectId: resolveProject(tx, at, meta.projectName),
        visibility,
        createdById: user.id,
        createdAt: at,
        updatedAt: at,
        versionCount: 1,
        latestVersion: 1,
        ...summaryOf(fileRows, mainPath),
        snippet: snippetOf(main),
      };
      tx.insert(artifacts).values(row).run();
      insertVersion(tx, { artifactId: id, authorId: user.id, number: 1, message: meta.message || "首次发布", source: meta.source, mainPath, createdAt: at }, fileRows);
      recordAudit(tx, at, {
        userId: user.id,
        action: "publish",
        artifactId: id,
        title: row.title,
        detail: `首次发布 v1 · ${VISIBILITY_LABEL[visibility]} · ${fileRows.length} 个文件 · ${SOURCE_LABEL[meta.source]}`,
      });
      return loadArtifact(tx, row);
    });
  } catch (error) {
    ctx.storage.removeArtifact(id);
    throw error;
  }
}

/** 给已有工件追加一个版本 */
export function appendVersion(ctx: AppContext, actor: Actor, artifactId: string, meta: PublishMeta, staged: StagedFile[]): Artifact {
  const user = requireScope(actor, "publish");
  const sorted = [...staged].sort(byPath);
  assertWithinLimits(sorted, getLimits(ctx.db));
  // 已经挪进版本目录的版本号，0 表示还没挪。失败时据此清理
  const placed = { number: 0 };
  try {
    return ctx.db.transaction((tx) => {
      const at = now(ctx);
      const row = requireArtifact(tx, artifactId);
      assertCanViewArtifact(actor, row);
      const previous = tx
        .select()
        .from(versions)
        .where(eq(versions.artifactId, row.id))
        .orderBy(desc(versions.number))
        .get();
      // 工件至少有一个版本，查不到说明数据坏了
      const lastNumber = previous?.number ?? 0;
      if (meta.baseline !== null && lastNumber !== meta.baseline) {
        throw new ApiError(
          409,
          `线上已经到 v${lastNumber}，你读的是 v${meta.baseline}。先读一遍最新版本再发布`,
          "stale_version",
        );
      }
      const number = lastNumber + 1;
      const mainPath = resolveMainPath(meta.mainPath, sorted, previous?.mainPath ?? null);
      placed.number = number;
      const fileRows = placeFiles(ctx, row.id, number, sorted);
      const message = meta.message || "追加版本";
      insertVersion(tx, { artifactId: row.id, authorId: user.id, number, message, source: meta.source, mainPath, createdAt: at }, fileRows);
      const main = sorted.find((file) => file.path === mainPath) ?? sorted[0];
      tx.update(artifacts)
        .set({ ...summaryOf(fileRows, mainPath), versionCount: number, latestVersion: number, snippet: snippetOf(main), updatedAt: at })
        .where(eq(artifacts.id, row.id))
        .run();
      recordAudit(tx, at, {
        userId: user.id,
        action: "append",
        artifactId: row.id,
        title: row.title,
        detail: `发布 v${number} · ${message} · ${SOURCE_LABEL[meta.source]}`,
      });
      return loadArtifact(tx, { ...row, ...summaryOf(fileRows, mainPath), versionCount: number, latestVersion: number, updatedAt: at });
    });
  } catch (error) {
    // 文件挪进去了但入库失败：把这一版的目录清掉，旧版本不受影响
    if (placed.number > 0) {
      ctx.storage.removeVersion({ artifactId: artifactId.trim().toLowerCase(), versionNumber: placed.number, path: "" });
    }
    throw error;
  }
}

/** 更新工件的标题、描述、标签、项目或可见范围。只有创建者和管理员能编辑 */
export function updateArtifact(ctx: AppContext, actor: Actor, artifactId: string, input: unknown): Artifact {
  const user = requireScope(actor, "publish");
  const body = asObject(input, "工件信息");
  const hasTitle = body.title !== undefined;
  const hasDescription = body.description !== undefined;
  const hasTags = body.tags !== undefined;
  const hasProject = body.projectName !== undefined;
  const hasVisibility = body.visibility !== undefined;
  if (!hasTitle && !hasDescription && !hasTags && !hasProject && !hasVisibility) {
    throw new ApiError(400, "至少需要提供一项要修改的内容", "empty_patch");
  }
  const nextTitle = hasTitle ? parseTitle(body.title) : undefined;
  const nextDescription = hasDescription ? parseDescription(body.description) : undefined;
  const nextTags = hasTags ? parseTags(body.tags) : undefined;
  const nextProjectName = hasProject ? parseProjectName(body.projectName) : undefined;
  const nextVisibility = hasVisibility ? parseVisibility(body.visibility) : undefined;

  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const row = requireArtifact(tx, artifactId);
    if (!canManageArtifact(actor, row)) throw new ApiError(403, "只有创建者和管理员能编辑工件信息", "forbidden");

    const titleChanged = nextTitle !== undefined && nextTitle !== row.title;
    const descChanged = nextDescription !== undefined && nextDescription !== row.description;
    const tagsChanged =
      nextTags !== undefined && (nextTags.length !== row.tags.length || nextTags.some((tag, index) => tag !== row.tags[index]));
    let projectChanged = false;
    let nextProjectId = row.projectId;
    if (nextProjectName !== undefined) {
      const currentProjectName =
        row.projectId === null
          ? ""
          : (tx.select({ name: projects.name }).from(projects).where(eq(projects.id, row.projectId)).get()?.name ?? "");
      if (nextProjectName !== currentProjectName) {
        nextProjectId = resolveProject(tx, at, nextProjectName);
        projectChanged = true;
      }
    }
    const visibilityChanged = nextVisibility !== undefined && nextVisibility !== row.visibility;
    const metaChanged = titleChanged || descChanged || tagsChanged || projectChanged;

    if (!metaChanged && !visibilityChanged) return loadArtifact(tx, row);

    const patch: Partial<typeof artifacts.$inferInsert> = {};
    if (titleChanged) patch.title = nextTitle;
    if (descChanged) patch.description = nextDescription;
    if (tagsChanged) patch.tags = nextTags;
    if (projectChanged) patch.projectId = nextProjectId;
    if (visibilityChanged) patch.visibility = nextVisibility;
    if (metaChanged) patch.updatedAt = at;

    tx.update(artifacts).set(patch).where(eq(artifacts.id, row.id)).run();
    if (projectChanged) pruneEmptyProject(tx, row.projectId);

    const updated: ArtifactRow = {
      ...row,
      title: titleChanged ? nextTitle! : row.title,
      description: descChanged ? nextDescription! : row.description,
      tags: tagsChanged ? nextTags! : row.tags,
      projectId: projectChanged ? nextProjectId : row.projectId,
      visibility: visibilityChanged ? nextVisibility! : row.visibility,
      updatedAt: metaChanged ? at : row.updatedAt,
    };

    if (metaChanged) {
      const changes: string[] = [];
      if (titleChanged) changes.push(`标题（原「${row.title}」）`);
      if (descChanged) changes.push("描述");
      if (tagsChanged) changes.push("标签");
      if (projectChanged) changes.push(`项目（${nextProjectName || "移出项目"}）`);
      recordAudit(tx, at, {
        userId: user.id,
        action: "update",
        artifactId: row.id,
        title: updated.title,
        detail: `修改了${changes.join("、")}`,
      });
    }
    if (visibilityChanged) {
      recordAudit(tx, at, {
        userId: user.id,
        action: "visibility",
        artifactId: row.id,
        title: updated.title,
        detail: nextVisibility === "team" ? "在团队中开放了工件" : "改为仅自己可见",
      });
    }

    return loadArtifact(tx, updated);
  });
}

export const updateArtifactVisibility = updateArtifact;

/** 删除工件。只有创建者和管理员能删；它的分享链接和评论一并清掉 */
export function deleteArtifact(ctx: AppContext, actor: Actor, artifactId: string): void {
  const user = requireScope(actor, "publish");
  const removed = ctx.db.transaction((tx) => {
    const at = now(ctx);
    const row = requireArtifact(tx, artifactId);
    if (!canDeleteArtifact(actor, row)) throw new ApiError(403, "只能删除自己创建的工件", "forbidden");
    // 版本、文件、评论、分享都由外键级联删除
    tx.delete(artifacts).where(eq(artifacts.id, row.id)).run();
    pruneEmptyProject(tx, row.projectId);
    recordAudit(tx, at, {
      userId: user.id,
      action: "delete",
      title: row.title,
      detail: `删除了工件（${row.versionCount} 个版本、${row.fileCount} 个文件）`,
    });
    return row.id;
  });
  ctx.storage.removeArtifact(removed);
}

/* ---------- 读取 ---------- */

export function getArtifactDetail(ctx: AppContext, actor: Actor, id: string): ArtifactDetail {
  return ctx.db.transaction((tx) => {
    const row = requireArtifact(tx, id);
    assertCanViewArtifact(actor, row);
    const artifact = loadArtifact(tx, row);
    // 同一毫秒里的记录按写入顺序排，新的在前
    const commentRows = tx
      .select()
      .from(comments)
      .where(eq(comments.artifactId, row.id))
      .orderBy(desc(comments.createdAt), sql`rowid desc`)
      .all();
    const shareRows = tx
      .select()
      .from(shares)
      .where(eq(shares.artifactId, row.id))
      .orderBy(desc(shares.createdAt), sql`rowid desc`)
      .all();
    const authorIds = new Set<string>([row.createdById]);
    for (const version of artifact.versions) authorIds.add(version.authorId);
    for (const comment of commentRows) authorIds.add(comment.authorId);
    for (const share of shareRows) authorIds.add(share.createdById);
    const authors: Record<string, User> = {};
    for (const userId of authorIds) {
      const found = tx.select().from(users).where(eq(users.id, userId)).get();
      if (found) authors[found.id] = toUser(found);
    }
    const project = row.projectId === null ? undefined : tx.select({ name: projects.name }).from(projects).where(eq(projects.id, row.projectId)).get();
    return {
      artifact,
      projectName: project?.name ?? null,
      comments: commentRows.map(toComment),
      shares: shareRows.map(toShare),
      authors,
    };
  });
}

/** 标题、描述、ID、标签里每个词都要出现 */
function searchCondition(q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  return and(
    ...words.map((word) => {
      const pattern = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
      return or(
        sql`${artifacts.title} LIKE ${pattern} ESCAPE '\\'`,
        sql`${artifacts.description} LIKE ${pattern} ESCAPE '\\'`,
        sql`${artifacts.id} LIKE ${pattern} ESCAPE '\\'`,
        sql`${artifacts.tags} LIKE ${pattern} ESCAPE '\\'`,
      );
    }),
  );
}

function facet<T>(rows: ArtifactRow[], keyOf: (row: ArtifactRow) => T, nameOf: (key: T) => string) {
  const counts = new Map<T, number>();
  for (const row of rows) {
    const key = keyOf(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, total]) => ({ value, name: nameOf(value), count: total }))
    .sort((a, b) => b.count - a.count);
}

export function listArtifacts(ctx: AppContext, actor: Actor, params: ListParams): ListResult {
  const at = now(ctx);
  const q = params.q?.trim() ?? "";
  const rangeMs = RANGE_MS[params.range ?? "all"] ?? Infinity;
  const includeAll = actor.user.role === "admin" && params.includeAll === true;
  const access = includeAll ? undefined : or(eq(artifacts.visibility, "team"), eq(artifacts.createdById, actor.user.id));
  const search = searchCondition(q);
  const recent = Number.isFinite(rangeMs) ? gte(artifacts.updatedAt, at - rangeMs) : undefined;
  const base = ctx.db.select().from(artifacts).where(and(access, search, recent)).all();
  // 新的在前，后面按这个顺序统计筛选项
  base.sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id));

  const userRows = ctx.db.select({ id: users.id, name: users.name }).from(users).all();
  const projectRows = ctx.db.select({ id: projects.id, name: projects.name }).from(projects).all();
  const userName = new Map(userRows.map((row) => [row.id, row.name]));
  const projectName = new Map(projectRows.map((row) => [row.id, row.name]));

  const facets: Facets = {
    projects: facet(base, (row) => row.projectId, (id) => (id === null ? "未归入项目" : (projectName.get(id) ?? "已删除的项目"))).map(
      ({ value, name, count: total }) => ({ id: value, name, count: total }),
    ),
    creators: facet(base, (row) => row.createdById, (id) => userName.get(id) ?? "已删除的成员").map(({ value, name, count: total }) => ({
      id: value,
      name,
      count: total,
    })),
    kinds: facet(base, (row) => row.mainKind, () => "").map(({ value, count: total }) => ({ kind: value, count: total })),
  };

  const kindFilter = params.kinds?.filter((kind) => KIND_PRIORITY.includes(kind)) ?? [];
  const filtered = base.filter((row) => {
    if (params.projectId !== undefined && params.projectId !== "") {
      if (params.projectId === "none" ? row.projectId !== null : row.projectId !== params.projectId) return false;
    }
    if (params.creatorId && row.createdById !== params.creatorId) return false;
    if (params.visibility && row.visibility !== params.visibility) return false;
    if (kindFilter.length > 0 && !kindFilter.includes(row.mainKind)) return false;
    return true;
  });

  const collate = TITLE_COLLATOR;
  filtered.sort((a, b) => {
    if (params.sort === "title") return collate.compare(a.title, b.title) || a.id.localeCompare(b.id);
    if (params.sort === "created") return b.createdAt - a.createdAt || a.id.localeCompare(b.id);
    return b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
  });

  const offset = params.offset ?? 0;
  const limit = Math.min(Math.max(params.limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const page = filtered.slice(offset, offset + limit);

  const ids = page.map((row) => row.id);
  const commentCounts = new Map<string, number>();
  const shareCounts = new Map<string, number>();
  if (ids.length > 0) {
    for (const row of ctx.db
      .select({ artifactId: comments.artifactId, count: count() })
      .from(comments)
      .where(inArray(comments.artifactId, ids))
      .groupBy(comments.artifactId)
      .all()) {
      commentCounts.set(row.artifactId, row.count);
    }
    for (const row of ctx.db
      .select({ artifactId: shares.artifactId, count: count() })
      .from(shares)
      .where(and(inArray(shares.artifactId, ids), isNull(shares.revokedAt), or(isNull(shares.expiresAt), gt(shares.expiresAt, at))))
      .groupBy(shares.artifactId)
      .all()) {
      shareCounts.set(row.artifactId, row.count);
    }
  }

  return {
    items: page.map(
      (row): ArtifactSummary => ({
        id: row.id,
        title: row.title,
        description: row.description,
        tags: row.tags,
        projectId: row.projectId,
        projectName: row.projectId === null ? null : (projectName.get(row.projectId) ?? null),
        visibility: row.visibility,
        createdById: row.createdById,
        creatorName: userName.get(row.createdById) ?? "已删除的成员",
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        latestVersion: row.latestVersion,
        versionCount: row.versionCount,
        fileCount: row.fileCount,
        size: row.size,
        mainKind: row.mainKind,
        mainPath: row.mainPath,
        commentCount: commentCounts.get(row.id) ?? 0,
        activeShareCount: shareCounts.get(row.id) ?? 0,
        snippet: row.snippet ?? null,
        mainContentId: row.mainFileId,
      }),
    ),
    total: filtered.length,
    facets,
  };
}

/* ---------- 评论 ---------- */

export function addComment(ctx: AppContext, actor: Actor, artifactId: string, input: unknown): Comment {
  const user = requireScope(actor, "comment");
  const body = asObject(input, "评论");
  const text = asString(body.body, "评论内容").trim();
  if (!text) throw new ApiError(400, "评论内容不能为空", "empty");
  if (text.length > 10_000) throw new ApiError(400, "评论最多 10000 个字", "too_long");
  const number = optionalNumber(body.versionNumber, "版本号");
  if (number === undefined || !Number.isInteger(number)) throw bad("版本号要是整数");
  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const row = requireArtifact(tx, artifactId);
    assertCanViewArtifact(actor, row);
    const version = tx
      .select({ id: versions.id })
      .from(versions)
      .where(and(eq(versions.artifactId, row.id), eq(versions.number, number)))
      .get();
    if (!version) throw new ApiError(400, "评论针对的版本不存在", "bad_version");
    const comment: CommentRow = {
      id: `${row.id}-c${randomId(8)}`,
      artifactId: row.id,
      versionNumber: number,
      authorId: user.id,
      // 拿密钥进来的都是 agent
      byAgent: actor.kind === "apiKey",
      body: text,
      createdAt: at,
    };
    tx.insert(comments).values(comment).run();
    return toComment(comment);
  });
}

export function deleteComment(ctx: AppContext, actor: Actor, artifactId: string, commentId: string): void {
  requireScope(actor, "comment");
  ctx.db.transaction((tx) => {
    const artifact = requireArtifact(tx, artifactId);
    assertCanViewArtifact(actor, artifact);
    const comment = tx
      .select()
      .from(comments)
      .where(and(eq(comments.artifactId, artifact.id), eq(comments.id, commentId)))
      .get();
    if (!comment) throw new ApiError(404, "评论不存在", "not_found");
    if (!canDeleteComment(actor, comment)) throw new ApiError(403, "只能删除自己的评论", "forbidden");
    tx.delete(comments).where(eq(comments.id, comment.id)).run();
  });
}

export function listComments(ctx: AppContext, actor: Actor, artifactId: string): Comment[] {
  requireScope(actor, "read");
  return ctx.db.transaction((tx) => {
    const row = requireArtifact(tx, artifactId);
    assertCanViewArtifact(actor, row);
    return tx
      .select()
      .from(comments)
      .where(eq(comments.artifactId, row.id))
      .orderBy(asc(comments.createdAt), sql`rowid`)
      .all()
      .map(toComment);
  });
}

/** 取某个文件的内容之前先确认它存在、属于哪个工件，以及当前用户有权访问 */
export function requireFile(ctx: AppContext, actor: Actor, fileId: string): { file: FileRow; artifact: ArtifactRow } {
  const file = ctx.db.select().from(files).where(eq(files.id, fileId)).get();
  if (!file) throw new ApiError(404, "文件不存在", "not_found");
  const artifact = ctx.db.select().from(artifacts).where(eq(artifacts.id, file.artifactId)).get();
  if (!artifact) throw new ApiError(404, "工件不存在或已被删除", "not_found");
  assertCanViewArtifact(actor, artifact);
  return { file, artifact };
}

/** 打包下载某个版本之前先确认工件和版本存在，以及当前用户有权访问 */
export function requireVersionFiles(
  ctx: AppContext,
  actor: Actor,
  artifactId: string,
  versionNumber: number,
): { artifact: ArtifactRow; version: VersionRow; files: FileRow[] } {
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new ApiError(400, "版本号要是从 1 开始的整数", "bad_request");
  }
  const artifact = requireArtifact(ctx.db, artifactId);
  assertCanViewArtifact(actor, artifact);
  const version = ctx.db
    .select()
    .from(versions)
    .where(and(eq(versions.artifactId, artifact.id), eq(versions.number, versionNumber)))
    .get();
  if (!version) throw new ApiError(404, "版本不存在", "not_found");
  const versionFiles = ctx.db.select().from(files).where(eq(files.versionId, version.id)).all().sort(byPath);
  return { artifact, version, files: versionFiles };
}
