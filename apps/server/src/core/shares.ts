/* 分享链接：创建、撤回，以及不登录怎么打开。 */

import { ApiError, DAY, ID_ALPHABET, PASSWORD_MAX_LENGTH, randomId } from "@artkeep/contract";
import type { Artifact, ArtifactVersion, ShareLink, SharedArtifact } from "@artkeep/contract/types";
import { and, eq } from "drizzle-orm";
import { artifacts, files, shares, users, versions } from "../db/schema.ts";
import type { ArtifactRow, FileRow, ShareRow, VersionRow } from "../db/schema.ts";
import { now, type AppContext } from "./context.ts";
import { recordAudit } from "./audit.ts";
import { assertCanViewArtifact, requireScope } from "./policy.ts";
import { toShare } from "./serialize.ts";
import type { Actor } from "./auth.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { randomChars, sign, verifySignature } from "../lib/crypto.ts";
import { asObject, optionalBoolean, optionalDays, optionalString } from "../lib/validate.ts";

/** 取内容凭证的有效期。撤回或过期后凭证立刻作废，所以不用很短 */
const ACCESS_KEY_TTL = 12 * 60 * 60_000;
/** 同一地址对同一条链接，15 分钟内最多错这么多次口令 */
const PASSPHRASE_MAX_FAILURES = 10;
/** 同一地址 15 分钟内最多试这么多条链接，防止换着链接猜口令 */
const SHARE_IP_MAX_ATTEMPTS = 120;
const SHARE_WINDOW = 15 * 60_000;

const tooManyAttempts = () => new ApiError(429, "尝试次数太多，请 15 分钟后再试", "rate_limited");

export interface ShareAccess {
  /** 用户这次输入的口令 */
  passphrase: string | null;
  /** 之前打开这条链接时发过的取内容凭证 */
  accessKey: string | null;
}

function createAccessKey(ctx: AppContext, share: ShareRow, at: number): string {
  const expiresAt = share.expiresAt === null ? at + ACCESS_KEY_TTL : Math.min(share.expiresAt, at + ACCESS_KEY_TTL);
  const payload = `${share.token}.${expiresAt}`;
  return `${payload}.${sign(ctx.config.secret, `share:${payload}`)}`;
}

function checkAccessKey(ctx: AppContext, share: ShareRow, key: string, at: number): boolean {
  const parts = key.split(".");
  if (parts.length !== 3 || parts[0] !== share.token) return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= at) return false;
  return verifySignature(ctx.config.secret, `share:${parts[0]}.${parts[1]}`, parts[2]);
}

function findArtifact(db: AppContext["db"], id: string): ArtifactRow | undefined {
  return db.select().from(artifacts).where(eq(artifacts.id, id)).get();
}

/** 工件的最新版本，连同它的文件。分享页只展示这一个版本 */
function latestVersion(db: AppContext["db"], artifact: ArtifactRow): ArtifactVersion | null {
  const version: VersionRow | undefined = db
    .select()
    .from(versions)
    .where(and(eq(versions.artifactId, artifact.id), eq(versions.number, artifact.latestVersion)))
    .get();
  if (!version) return null;
  const rows = db.select().from(files).where(eq(files.versionId, version.id)).all().sort((a, b) => a.path.localeCompare(b.path));
  return {
    id: version.id,
    number: version.number,
    message: version.message,
    createdAt: version.createdAt,
    authorId: version.authorId,
    source: version.source,
    mainPath: version.mainPath,
    files: rows.map((file) => ({
      id: file.id,
      path: file.path,
      size: file.size,
      kind: file.kind,
      contentType: file.contentType,
      contentId: file.id,
    })),
  };
}

export async function createShare(ctx: AppContext, actor: Actor, artifactId: string, input: unknown): Promise<ShareLink> {
  const user = requireScope(actor, "publish");
  const body = asObject(input, "分享设置");
  const expiresDays = optionalDays(body.expiresDays, "有效期") ?? null;
  const allowDownload = optionalBoolean(body.allowDownload, "允许下载") ?? true;
  const passphrase = (optionalString(body.passphrase, "口令") ?? "").trim();
  if (passphrase.length > 64) throw new ApiError(400, "口令最多 64 个字", "bad_passphrase");
  // 先算哈希（要 await），再进事务确认工件还在并写入
  const passphraseHash = passphrase ? await hashPassword(passphrase) : null;
  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const artifact = findArtifact(tx, artifactId.trim().toLowerCase());
    if (!artifact) throw new ApiError(404, "工件不存在或已被删除", "not_found");
    assertCanViewArtifact(actor, artifact);
    const share: ShareRow = {
      id: `${artifact.id}-s${randomId(8)}`,
      artifactId: artifact.id,
      createdById: user.id,
      createdAt: at,
      expiresAt: expiresDays === null ? null : at + expiresDays * DAY,
      passphraseHash,
      revokedAt: null,
      visitCount: 0,
      lastVisitedAt: null,
      token: randomChars(16, ID_ALPHABET),
      allowDownload,
    };
    tx.insert(shares).values(share).run();
    recordAudit(tx, at, {
      userId: user.id,
      action: "share",
      artifactId: artifact.id,
      title: artifact.title,
      detail: passphrase ? "创建了带口令的分享链接" : allowDownload ? "创建了分享链接，允许下载" : "创建了分享链接，只能在线查看",
    });
    return toShare(share);
  });
}

/** 撤回分享。成员都能撤回任何工件上的分享，和网页上的做法一致 */
export function revokeShare(ctx: AppContext, actor: Actor, artifactId: string, shareId: string): ShareLink {
  const user = requireScope(actor, "publish");
  return ctx.db.transaction((tx) => {
    const artifact = findArtifact(tx, artifactId.trim().toLowerCase());
    if (!artifact) throw new ApiError(404, "工件不存在或已被删除", "not_found");
    assertCanViewArtifact(actor, artifact);
    const share = tx.select().from(shares).where(and(eq(shares.id, shareId), eq(shares.artifactId, artifact.id))).get();
    if (!share) throw new ApiError(404, "分享链接不存在", "not_found");
    const at = now(ctx);
    if (share.revokedAt !== null) return toShare(share);
    const revokedAt = at;
    tx.update(shares).set({ revokedAt }).where(eq(shares.id, share.id)).run();
    recordAudit(tx, at, { userId: user.id, action: "unshare", artifactId: artifact.id, title: artifact.title, detail: "撤回了分享链接" });
    return toShare({ ...share, revokedAt });
  });
}

interface OpenedShare {
  share: ShareRow;
  artifact: ArtifactRow;
}

/** 打开一条分享链接。状态不对、口令不对都在这里拦下 */
export async function openShare(ctx: AppContext, token: string, access: ShareAccess, ip: string): Promise<OpenedShare> {
  const at = now(ctx);
  const byAddress = `share:ip:${ip}`;
  if (ctx.limiter.count(byAddress, at) >= SHARE_IP_MAX_ATTEMPTS) throw tooManyAttempts();
  const share = ctx.db.select().from(shares).where(eq(shares.token, token)).get();
  if (!share) throw new ApiError(404, "这条链接不存在", "not_found");
  if (share.revokedAt !== null) throw new ApiError(410, "链接已撤回", "revoked");
  if (share.expiresAt !== null && share.expiresAt <= at) throw new ApiError(410, "链接已失效", "expired");
  const artifact = findArtifact(ctx.db, share.artifactId);
  if (!artifact) throw new ApiError(404, "分享的内容已经被删除", "not_found");
  if (share.passphraseHash === null) return { share, artifact };

  // 要口令的链接：带着之前发过的取内容凭证也行，省得每取一个文件都输一次口令
  if (access.accessKey !== null && checkAccessKey(ctx, share, access.accessKey, at)) return { share, artifact };
  // 创建时口令去过首尾空白，核对时也一样；大小写必须一致
  const passphrase = access.passphrase?.trim() ?? "";
  if (passphrase === "") throw new ApiError(403, "这条链接需要口令", "passphrase_required");
  if (passphrase.length > PASSWORD_MAX_LENGTH) throw new ApiError(401, "口令不对", "invalid_passphrase");

  const byLink = `share:${ip}:${token}`;
  if (ctx.limiter.count(byLink, at) >= PASSPHRASE_MAX_FAILURES) throw tooManyAttempts();
  ctx.limiter.hit(byAddress, SHARE_IP_MAX_ATTEMPTS, SHARE_WINDOW, at);
  const matched = await verifyPassword(share.passphraseHash, passphrase);
  if (!matched) {
    ctx.limiter.hit(byLink, PASSPHRASE_MAX_FAILURES, SHARE_WINDOW, at);
    throw new ApiError(401, "口令不对", "invalid_passphrase");
  }
  return { share, artifact };
}

/** 打开分享页：记一次访问，发一个取内容凭证。分享页始终展示最新版本 */
export async function visitShare(ctx: AppContext, token: string, access: ShareAccess, ip: string): Promise<SharedArtifact> {
  const { share, artifact } = await openShare(ctx, token, access, ip);
  const at = now(ctx);
  ctx.db.update(shares).set({ visitCount: share.visitCount + 1, lastVisitedAt: at }).where(eq(shares.id, share.id)).run();
  const latest = latestVersion(ctx.db, artifact);
  if (!latest) throw new ApiError(404, "分享的内容已经被删除", "not_found");
  const creator = ctx.db.select({ name: users.name }).from(users).where(eq(users.id, artifact.createdById)).get();
  const shown: Artifact = {
    id: artifact.id,
    title: artifact.title,
    description: artifact.description,
    tags: [...artifact.tags],
    projectId: artifact.projectId,
    visibility: artifact.visibility,
    createdById: artifact.createdById,
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt,
    versions: [latest],
  };
  return {
    artifact: shown,
    creatorName: creator?.name ?? "已删除的成员",
    allowDownload: share.allowDownload,
    expiresAt: share.expiresAt,
    accessKey: createAccessKey(ctx, share, at),
  };
}

/** 取分享页上的文件内容：只能取最新版本里的文件 */
export async function openSharedFile(ctx: AppContext, token: string, access: ShareAccess, ip: string, fileId: string): Promise<{ file: FileRow; share: ShareRow }> {
  const { share, artifact } = await openShare(ctx, token, access, ip);
  const file = ctx.db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.artifactId, artifact.id), eq(files.versionNumber, artifact.latestVersion)))
    .get();
  if (!file) throw new ApiError(403, "这个文件不在分享范围内", "forbidden");
  return { file, share };
}

/** 打包下载分享页最新版本：校验分享权限与允许下载设置 */
export async function openSharedArchive(
  ctx: AppContext,
  token: string,
  access: ShareAccess,
  ip: string,
): Promise<{ artifact: ArtifactRow; version: VersionRow; files: FileRow[]; share: ShareRow }> {
  const { share, artifact } = await openShare(ctx, token, access, ip);
  if (!share.allowDownload) throw new ApiError(403, "这条链接只能在线查看，不能下载", "forbidden");
  const version = ctx.db
    .select()
    .from(versions)
    .where(and(eq(versions.artifactId, artifact.id), eq(versions.number, artifact.latestVersion)))
    .get();
  if (!version) throw new ApiError(404, "分享的内容已经被删除", "not_found");
  const versionFiles = ctx.db
    .select()
    .from(files)
    .where(eq(files.versionId, version.id))
    .all()
    .sort((a, b) => a.path.localeCompare(b.path));
  return { artifact, version, files: versionFiles, share };
}
