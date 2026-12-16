/* 网页沙箱预览的短时签名凭证：
   凭证只限定某个工件的某一个版本，不包含用户会话信息。
   预览请求始终以不透明源沙箱响应（CSP: sandbox），让多文件网页和 ES Module 分包正常加载，同时完全隔离主站登录态。 */

import { ApiError } from "@artkeep/contract";
import { and, eq } from "drizzle-orm";
import { artifacts, files, shares, versions } from "../db/schema.ts";
import type { ArtifactRow, FileRow, VersionRow } from "../db/schema.ts";
import type { Actor } from "./auth.ts";
import { now, type AppContext } from "./context.ts";
import { assertCanViewArtifact, requireActor } from "./policy.ts";
import { openShare, type ShareAccess } from "./shares.ts";
import { sign, verifySignature } from "../lib/crypto.ts";

/** 预览凭证默认有效期：12 小时。工件删除或分享撤回后立即失效 */
const PREVIEW_TOKEN_TTL = 12 * 60 * 60_000;
const NO_SHARE = "-";

export interface PreviewToken {
  token: string;
  expiresAt: number;
}

export interface ResolvedPreview {
  artifact: ArtifactRow;
  version: VersionRow;
  files: FileRow[];
}

function issueToken(ctx: AppContext, artifactId: string, versionNumber: number, shareToken: string, expiresAt: number): PreviewToken {
  const payload = `${artifactId}.${versionNumber}.${shareToken}.${expiresAt}`;
  const sig = sign(ctx.config.secret, `preview:${payload}`);
  return { token: `${payload}.${sig}`, expiresAt };
}

/** 成员预览指定版本：校验读权限、工件可见范围和版本存在 */
export function createMemberPreviewToken(ctx: AppContext, actor: Actor | null, artifactId: string, versionNumber: number): PreviewToken {
  const checked = requireActor(actor, "read");
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new ApiError(400, "版本号不合法", "bad_version");
  }
  const id = artifactId.trim().toLowerCase();
  const artifact = ctx.db.select().from(artifacts).where(eq(artifacts.id, id)).get();
  if (!artifact) throw new ApiError(404, "工件不存在或已被删除", "not_found");
  assertCanViewArtifact(checked, artifact);
  const version = ctx.db
    .select()
    .from(versions)
    .where(and(eq(versions.artifactId, artifact.id), eq(versions.number, versionNumber)))
    .get();
  if (!version) throw new ApiError(404, "这个版本不存在", "not_found");
  const at = now(ctx);
  return issueToken(ctx, artifact.id, version.number, NO_SHARE, at + PREVIEW_TOKEN_TTL);
}

/** 公开分享页预览最新版本：校验分享链接与口令/凭证，不增加访问计数 */
export async function createSharedPreviewToken(ctx: AppContext, shareToken: string, access: ShareAccess, ip: string): Promise<PreviewToken> {
  const { share, artifact } = await openShare(ctx, shareToken, access, ip);
  const at = now(ctx);
  const expiresAt = share.expiresAt === null ? at + PREVIEW_TOKEN_TTL : Math.min(share.expiresAt, at + PREVIEW_TOKEN_TTL);
  return issueToken(ctx, artifact.id, artifact.latestVersion, share.token, expiresAt);
}

/** 校验预览凭证并取出该版本的全部文件清单 */
export function resolvePreviewVersion(ctx: AppContext, token: string): ResolvedPreview {
  const parts = token.split(".");
  if (parts.length !== 5) throw new ApiError(403, "预览链接无效", "invalid_preview");
  const [artifactId, versionText, shareToken, expiresText, sig] = parts;
  const versionNumber = Number(versionText);
  const expiresAt = Number(expiresText);
  if (!artifactId || !Number.isInteger(versionNumber) || versionNumber < 1 || !Number.isSafeInteger(expiresAt)) {
    throw new ApiError(403, "预览链接无效", "invalid_preview");
  }
  const payload = `${artifactId}.${versionText}.${shareToken}.${expiresText}`;
  if (!verifySignature(ctx.config.secret, `preview:${payload}`, sig)) {
    throw new ApiError(403, "预览链接无效", "invalid_preview");
  }
  const at = now(ctx);
  if (expiresAt <= at) throw new ApiError(410, "预览链接已过期，请刷新页面", "preview_expired");

  if (shareToken !== NO_SHARE) {
    const share = ctx.db.select().from(shares).where(eq(shares.token, shareToken)).get();
    if (!share || share.artifactId !== artifactId) throw new ApiError(404, "分享链接不存在", "not_found");
    if (share.revokedAt !== null) throw new ApiError(410, "分享链接已撤回", "revoked");
    if (share.expiresAt !== null && share.expiresAt <= at) throw new ApiError(410, "分享链接已失效", "expired");
  }

  const artifact = ctx.db.select().from(artifacts).where(eq(artifacts.id, artifactId)).get();
  if (!artifact) throw new ApiError(404, "工件不存在或已被删除", "not_found");
  const version = ctx.db
    .select()
    .from(versions)
    .where(and(eq(versions.artifactId, artifact.id), eq(versions.number, versionNumber)))
    .get();
  if (!version) throw new ApiError(404, "这个版本不存在", "not_found");
  const rows = ctx.db.select().from(files).where(eq(files.versionId, version.id)).all();
  return { artifact, version, files: rows };
}

/** 按相对路径定位版本内的文件，防止路径穿越 */
export function resolvePreviewFile(versionFiles: FileRow[], rawPath: string): FileRow | null {
  const clean = rawPath.replace(/^\/+/, "");
  if (!clean) return null;
  const parts = clean.split("/");
  if (parts.some((seg) => !seg || seg === "." || seg === ".." || seg.includes("\\") || seg.includes("\0"))) {
    return null;
  }
  const normalized = parts.join("/");
  const exact = versionFiles.find((file) => file.path === normalized);
  if (exact) return exact;
  const lower = normalized.toLowerCase();
  return versionFiles.find((file) => file.path.toLowerCase() === lower) ?? null;
}
