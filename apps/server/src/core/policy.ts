/* 权限：谁能做什么。角色只有管理员和成员两种，规则直接写成函数，不引策略引擎。

   成员      发布、查阅、评论、分享任何工件；只能删除自己创建的工件和自己的评论
   管理员    成员的全部权限，另外能删除任何工件和评论、管理成员、密钥和设置
   API 密钥  以所有者的身份操作，另外受权限范围限制：
               publish 发布、追加版本、分享、删除（删除照样只能删所有者自己的）
               read    列出、读取、取文件内容、读评论
               comment 以 agent 的身份写评论 */

import { ApiError } from "@artkeep/contract";
import type { ApiKeyScope } from "@artkeep/contract/types";
import type { ArtifactRow, CommentRow, UserRow } from "../db/schema.ts";
import type { Actor } from "./auth.ts";

const SCOPE_LABEL: Record<ApiKeyScope, string> = { publish: "发布", read: "读取", comment: "评论" };

const unauthorized = () => new ApiError(401, "尚未登录", "unauthorized");

/** 要登录，返回这个成员 */
export function requireUser(actor: Actor | null | undefined): UserRow {
  if (!actor) throw unauthorized();
  return actor.user;
}

/** 要管理员。没登录是 401，登录了但不是管理员是 403 */
export function requireAdmin(actor: Actor | null | undefined): UserRow {
  const user = requireUser(actor);
  if (user.role !== "admin") throw new ApiError(403, "只有管理员能做这个操作", "forbidden");
  return user;
}

/** 要有某项权限范围，返回这个行动者。网页登录的成员什么都能做，这条只拦权限不够的 API 密钥 */
export function requireActor(actor: Actor | null | undefined, scope: ApiKeyScope): Actor {
  if (!actor) throw unauthorized();
  if (actor.kind === "apiKey" && !actor.scopes.has(scope)) {
    throw new ApiError(403, `这把密钥没有「${SCOPE_LABEL[scope]}」权限`, "missing_scope");
  }
  return actor;
}

export function requireScope(actor: Actor | null | undefined, scope: ApiKeyScope): UserRow {
  return requireActor(actor, scope).user;
}

/** 只有创建者和管理员能删除工件 */
export function canDeleteArtifact(actor: Actor, artifact: Pick<ArtifactRow, "createdById">): boolean {
  return actor.user.role === "admin" || artifact.createdById === actor.user.id;
}

/** 只有作者和管理员能删除评论 */
export function canDeleteComment(actor: Actor, comment: Pick<CommentRow, "authorId">): boolean {
  return actor.user.role === "admin" || comment.authorId === actor.user.id;
}
