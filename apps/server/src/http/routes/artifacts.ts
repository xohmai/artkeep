/* 工件相关的接口：列表、详情、发布、评论、分享，以及取文件内容。 */

import { Hono } from "hono";
import type { Context } from "hono";
import { ApiError, VISIBILITIES } from "@artkeep/contract";
import type { FileKind, ListParams, TimeRange, Visibility } from "@artkeep/contract/types";
import {
  addComment,
  appendVersion,
  deleteArtifact,
  deleteComment,
  getArtifactDetail,
  listArtifacts,
  listComments,
  parsePublishMeta,
  publish,
  requireFile,
  requireVersionFiles,
  updateArtifactVisibility,
} from "../../core/artifacts.ts";
import { createMemberPreviewToken } from "../../core/preview.ts";
import { createShare, revokeShare } from "../../core/shares.ts";
import { getLimits } from "../../core/settings.ts";
import { getLibraryMeta } from "../../core/library.ts";
import { requireActor } from "../../core/policy.ts";
import { assertSameOrigin, readJsonBody } from "../request.ts";
import type { AppEnv } from "../request.ts";
import { archiveResponse } from "../archive.ts";
import { fileResponse } from "../content.ts";
import { discardUpload, receiveUpload, type ReceivedUpload } from "../upload.ts";

const RANGES: readonly TimeRange[] = ["day", "week", "month", "all"];
const SORTS: readonly NonNullable<ListParams["sort"]>[] = ["updated", "created", "title"];
const MAX_PAGE_SIZE = 100;

function parseListParams(c: Context<AppEnv>): ListParams {
  const one = (key: string) => c.req.query(key);
  const offset = Number(one("offset"));
  const limit = Number(one("limit"));
  const range = one("range") as TimeRange | undefined;
  const sort = one("sort") as NonNullable<ListParams["sort"]> | undefined;
  const visibility = one("visibility") as Visibility | undefined;
  const includeAll = one("includeAll") === "1" || one("includeAll") === "true";
  const kinds = one("kinds")?.split(",").map((kind) => kind.trim()).filter(Boolean) as FileKind[] | undefined;
  return {
    q: one("q")?.trim() || undefined,
    projectId: one("projectId") || undefined,
    creatorId: one("creatorId") || undefined,
    kinds,
    visibility: visibility && (VISIBILITIES as readonly string[]).includes(visibility) ? visibility : undefined,
    includeAll: includeAll || undefined,
    range: range && RANGES.includes(range) ? range : undefined,
    sort: sort && SORTS.includes(sort) ? sort : undefined,
    offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : undefined,
    limit: Number.isSafeInteger(limit) && limit >= 1 ? Math.min(limit, MAX_PAGE_SIZE) : undefined,
  };
}

/** 网页登录的写操作要过来源校验；拿密钥进来的没有 Cookie，不存在冒用登录态的问题 */
function guardWrite(c: Context<AppEnv>): void {
  if (c.get("actor")?.kind === "session") assertSameOrigin(c);
}

/** 发布：新建工件，或者给已有的追加版本。文件先流进暂存目录，入库成功后暂存目录删掉 */
async function handlePublish(c: Context<AppEnv>, artifactId?: string) {
  const ctx = c.get("ctx");
  const actor = requireActor(c.get("actor"), "publish");
  guardWrite(c);
  let upload: ReceivedUpload;
  try {
    upload = await receiveUpload(c, getLimits(ctx.db));
  } catch (error) {
    // 超限时对方往往还在往上送。关掉连接，别让它白送完
    if (error instanceof ApiError && error.status === 413) c.header("Connection", "close");
    throw error;
  }
  try {
    const meta = parsePublishMeta(upload.meta, actor, artifactId === undefined ? "create" : "append");
    const artifact =
      artifactId === undefined ? publish(ctx, actor, meta, upload.files) : appendVersion(ctx, actor, artifactId, meta, upload.files);
    return c.json(artifact);
  } finally {
    await discardUpload(upload.dir);
  }
}

export function artifactRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/meta", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    const includeAll = c.req.query("includeAll") === "1" || c.req.query("includeAll") === "true";
    return c.json(getLibraryMeta(ctx, actor, { includeAll }));
  });

  api.get("/artifacts", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    return c.json(listArtifacts(ctx, actor, parseListParams(c)));
  });

  api.get("/artifacts/:id", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    return c.json(getArtifactDetail(ctx, actor, c.req.param("id")));
  });

  api.post("/artifacts", (c) => handlePublish(c));

  api.patch("/artifacts/:id", async (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "publish");
    guardWrite(c);
    return c.json(updateArtifactVisibility(ctx, actor, c.req.param("id"), await readJsonBody(c)));
  });

  api.post("/artifacts/:id/versions", (c) => handlePublish(c, c.req.param("id")));

  api.delete("/artifacts/:id", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "publish");
    guardWrite(c);
    deleteArtifact(ctx, actor, c.req.param("id"));
    return c.json({ ok: true });
  });

  /* ---------- 评论 ---------- */

  api.get("/artifacts/:id/comments", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    return c.json(listComments(ctx, actor, c.req.param("id")));
  });

  api.post("/artifacts/:id/comments", async (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "comment");
    guardWrite(c);
    return c.json(addComment(ctx, actor, c.req.param("id"), await readJsonBody(c)));
  });

  api.delete("/artifacts/:id/comments/:commentId", async (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "comment");
    guardWrite(c);
    deleteComment(ctx, actor, c.req.param("id"), c.req.param("commentId"));
    return c.json({ ok: true });
  });

  /* ---------- 分享 ---------- */

  api.post("/artifacts/:id/shares", async (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "publish");
    guardWrite(c);
    return c.json(await createShare(ctx, actor, c.req.param("id"), await readJsonBody(c)));
  });

  api.delete("/artifacts/:id/shares/:shareId", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "publish");
    guardWrite(c);
    return c.json(revokeShare(ctx, actor, c.req.param("id"), c.req.param("shareId")));
  });

  api.get("/artifacts/:id/versions/:version/preview-token", (c) => {
    const ctx = c.get("ctx");
    const version = Number(c.req.param("version"));
    return c.json(createMemberPreviewToken(ctx, c.get("actor"), c.req.param("id"), version));
  });

  /** 打包下载某个版本的全部文件（支持 HEAD 预检） */
  const handleArchive = (c: Context<AppEnv>, artifactId: string, rawVersion: string, head: boolean) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    const target = requireVersionFiles(ctx, actor, artifactId, Number(rawVersion));
    return archiveResponse(ctx, target, { head }, c.req.raw);
  };
  api.on("HEAD", "/artifacts/:id/versions/:version/archive", (c) => handleArchive(c, c.req.param("id"), c.req.param("version"), true));
  api.get("/artifacts/:id/versions/:version/archive", (c) => handleArchive(c, c.req.param("id"), c.req.param("version"), false));

  /* ---------- 文件内容 ---------- */

  api.get("/files/:fileId/content", (c) => {
    const ctx = c.get("ctx");
    const actor = requireActor(c.get("actor"), "read");
    const { file } = requireFile(ctx, actor, c.req.param("fileId"));
    return fileResponse(ctx, file, { download: c.req.query("download") === "1" }, c.req.raw);
  });

  return api;
}
