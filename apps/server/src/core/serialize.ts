/* 数据库行转成接口返回的结构。对外只从这里出，密码哈希、密钥哈希、口令哈希永远不会被带出去。 */

import type { ApiKey, Comment, ShareLink, User } from "@artkeep/contract/types";
import type { ApiKeyRow, CommentRow, ShareRow, UserRow } from "../db/schema.ts";

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    role: row.role,
    status: row.status,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
  };
}

export function toApiKey(row: ApiKeyRow): ApiKey {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.ownerId,
    scopes: [...row.scopes],
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    prefix: row.prefix,
  };
}

export function toComment(row: CommentRow): Comment {
  return {
    id: row.id,
    artifactId: row.artifactId,
    versionNumber: row.versionNumber,
    authorId: row.authorId,
    byAgent: row.byAgent,
    body: row.body,
    createdAt: row.createdAt,
  };
}

export function toShare(row: ShareRow): ShareLink {
  return {
    id: row.id,
    artifactId: row.artifactId,
    createdById: row.createdById,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    hasPassphrase: row.passphraseHash !== null,
    revokedAt: row.revokedAt,
    visitCount: row.visitCount,
    lastVisitedAt: row.lastVisitedAt,
    token: row.token,
    allowDownload: row.allowDownload,
  };
}
