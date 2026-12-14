/* 成员管理：列表、改角色、停用和启用。添加成员在 auth.ts 的 addMember。 */

import { ApiError } from "@artkeep/contract";
import type { MemberWithStats, Role, UserStatus } from "@artkeep/contract/types";
import { and, count, eq, isNull, ne, sql } from "drizzle-orm";
import { apiKeys, artifacts, users, type UserRow } from "../db/schema.ts";
import type { AppContext } from "./context.ts";
import type { Executor } from "../db/index.ts";
import { now } from "./context.ts";
import { deleteUserSessions } from "./auth.ts";
import { recordAudit } from "./audit.ts";
import { toUser } from "./serialize.ts";
import { asObject, bad } from "../lib/validate.ts";

export function listMembers(db: Executor): MemberWithStats[] {
  // 按写入顺序，也就是加入的先后。同一毫秒里加进来的两个人也有确定的顺序
  const rows = db.select().from(users).orderBy(sql`rowid`).all();
  const artifactsBy = new Map(
    db.select({ ownerId: artifacts.createdById, count: count() }).from(artifacts).groupBy(artifacts.createdById).all().map((row) => [row.ownerId, row.count]),
  );
  const keysBy = new Map(
    db
      .select({ ownerId: apiKeys.ownerId, count: count() })
      .from(apiKeys)
      .where(isNull(apiKeys.revokedAt))
      .groupBy(apiKeys.ownerId)
      .all()
      .map((row) => [row.ownerId, row.count]),
  );
  return rows.map((row) => ({
    ...toUser(row),
    artifactCount: artifactsBy.get(row.id) ?? 0,
    activeKeyCount: keysBy.get(row.id) ?? 0,
  }));
}

/** 除了这个人之外，还有几个在用的管理员 */
function otherActiveAdmins(db: Executor, userId: string): number {
  return db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.status, "active"), ne(users.id, userId)))
    .all().length;
}

export function updateMember(ctx: AppContext, admin: UserRow, id: string, patch: unknown): UserRow {
  const body = asObject(patch ?? {}, "改动");
  let role: Role | undefined;
  let status: UserStatus | undefined;
  if (body.role !== undefined) {
    if (body.role !== "admin" && body.role !== "member") throw bad("角色只能是管理员或成员", "bad_role");
    role = body.role;
  }
  if (body.status !== undefined) {
    if (body.status !== "active" && body.status !== "disabled") throw bad("状态只能是在用或停用", "bad_status");
    status = body.status;
  }

  return ctx.db.transaction((tx) => {
    const user = tx.select().from(users).where(eq(users.id, id)).get();
    if (!user) throw new ApiError(404, "成员不存在", "not_found");
    if (user.id === admin.id && (role === "member" || status === "disabled")) {
      throw new ApiError(400, "不能改动自己的角色，也不能停用自己", "self");
    }
    const changes: string[] = [];
    if (role !== undefined && role !== user.role) {
      const keepingAdmin = role === "admin" || user.status !== "active";
      if (!keepingAdmin && otherActiveAdmins(tx, user.id) === 0) {
        throw new ApiError(400, "至少要保留一位在用的管理员", "last_admin");
      }
      changes.push(`把「${user.name}」${role === "admin" ? "设为管理员" : "改为成员"}`);
      tx.update(users).set({ role }).where(eq(users.id, user.id)).run();
      user.role = role;
    }
    if (status !== undefined && status !== user.status) {
      if (status === "disabled" && user.role === "admin" && otherActiveAdmins(tx, user.id) === 0) {
        throw new ApiError(400, "至少要保留一位在用的管理员", "last_admin");
      }
      changes.push(`${status === "disabled" ? "停用" : "重新启用"}了成员「${user.name}」`);
      tx.update(users).set({ status }).where(eq(users.id, user.id)).run();
      user.status = status;
      // 停用后立刻踢掉所有登录。API 密钥不吊销，但每次使用都会检查所有者状态，所以同样立刻失效
      if (status === "disabled") deleteUserSessions(tx, user.id);
    }
    if (changes.length > 0) {
      recordAudit(tx, now(ctx), { userId: admin.id, action: "member", title: user.name, detail: changes.join("；") });
    }
    return user;
  });
}
