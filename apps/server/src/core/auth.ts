/* 账号与凭证：密码、会话、API 密钥，以及进来的人是谁。谁能做什么在 policy.ts。 */

import { ApiError, API_KEY_PREFIX, DAY, HANDLE_RE, NAME_MAX_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, randomId, ROLE_LABEL } from "@artkeep/contract";
import type { ApiKeyScope, Role } from "@artkeep/contract/types";
import { eq, lt } from "drizzle-orm";
import { apiKeys, sessions, users, type ApiKeyRow, type UserRow } from "../db/schema.ts";
import type { Executor } from "../db/index.ts";
import { now, type AppContext } from "./context.ts";
import { recordAudit } from "./audit.ts";
import { getSettings } from "./settings.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { generateApiKey, randomToken, sha256Hex } from "../lib/crypto.ts";

/**
 * 进来的人。网页登录是会话，CLI 和 agent 拿的是 API 密钥。
 * 两者都以某个成员的身份操作，密钥另外受权限范围限制。
 */
export type Actor =
  | { kind: "session"; user: UserRow; sessionId: string }
  | { kind: "apiKey"; user: UserRow; key: ApiKeyRow; scopes: ReadonlySet<ApiKeyScope> };

/** 会话 14 天有效，一直在用就一直续 */
export const SESSION_TTL = 14 * DAY;
/** 剩余不到 7 天时续期 */
const SESSION_RENEW_BELOW = 7 * DAY;
/** 成员的最近活跃时间最多 5 分钟记一次 */
const LAST_SEEN_INTERVAL = 5 * 60_000;
/** 同一地址、同一用户名，15 分钟内最多错这么多次 */
const LOGIN_MAX_FAILURES = 10;
/** 同一地址 15 分钟内最多尝试这么多次登录，防止换着用户名猜 */
const LOGIN_IP_MAX_ATTEMPTS = 60;
const LOGIN_WINDOW = 15 * 60_000;
/** 密钥的最近使用时间最多 5 分钟记一次 */
const KEY_LAST_USED_INTERVAL = 5 * 60_000;

const tooManyAttempts = () => new ApiError(429, "尝试次数太多，请 15 分钟后再试", "rate_limited");

export interface NewUserInput {
  name: string;
  handle: string;
  password: string;
}

interface NormalizedHandle {
  name: string;
  handle: string;
}

function checkNewUser(input: NewUserInput): NormalizedHandle {
  const name = input.name.trim();
  const handle = input.handle.trim().toLowerCase();
  if (!name || name.length > NAME_MAX_LENGTH) throw new ApiError(400, "姓名需要 1 到 20 个字", "bad_name");
  if (!HANDLE_RE.test(handle)) {
    throw new ApiError(400, "用户名是 3 到 20 位小写字母、数字或连字符，以字母或数字开头", "bad_handle");
  }
  if (input.password.length < PASSWORD_MIN_LENGTH) throw new ApiError(400, "密码至少 8 位", "bad_password");
  if (input.password.length > PASSWORD_MAX_LENGTH) {
    throw new ApiError(400, `密码最多 ${PASSWORD_MAX_LENGTH} 位`, "bad_password");
  }
  return { name, handle };
}

/** 密码要先算好哈希再进来：这里没有 await，检查用户名和写入之间插不进别的请求 */
function insertUser(db: Executor, at: number, input: NormalizedHandle & { role: Role; passwordHash: string }): UserRow {
  const exists = db.select({ id: users.id }).from(users).where(eq(users.handle, input.handle)).get();
  if (exists) throw new ApiError(409, `用户名 ${input.handle} 已经被占用`, "handle_taken");
  const row: UserRow = {
    id: `u-${randomId(8)}`,
    name: input.name,
    handle: input.handle,
    role: input.role,
    status: "active",
    passwordHash: input.passwordHash,
    createdAt: at,
    lastSeenAt: null,
  };
  db.insert(users).values(row).run();
  return row;
}

/** 自己注册。第一个注册的账号成为管理员，之后要管理员打开公开注册才行 */
export async function signUp(ctx: AppContext, input: NewUserInput): Promise<UserRow> {
  const checked = checkNewUser(input);
  const passwordHash = await hashPassword(input.password);
  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const first = tx.select({ id: users.id }).from(users).limit(1).get() === undefined;
    if (!first && !getSettings(tx).publicSignup) {
      throw new ApiError(403, "管理员关闭了公开注册，请联系管理员添加账号", "signup_closed");
    }
    const user = insertUser(tx, at, { ...checked, role: first ? "admin" : "member", passwordHash });
    recordAudit(tx, at, {
      userId: user.id,
      action: "member",
      title: user.name,
      detail: first ? "初始化站点时创建的管理员账号" : "通过公开注册加入",
    });
    return user;
  });
}

/** 管理员添加成员 */
export async function addMember(ctx: AppContext, admin: UserRow, input: NewUserInput & { role: Role }): Promise<UserRow> {
  const checked = checkNewUser(input);
  if (input.role !== "admin" && input.role !== "member") {
    throw new ApiError(400, "角色只能是管理员或成员", "bad_role");
  }
  const passwordHash = await hashPassword(input.password);
  return ctx.db.transaction((tx) => {
    const at = now(ctx);
    const user = insertUser(tx, at, { ...checked, role: input.role, passwordHash });
    recordAudit(tx, at, {
      userId: admin.id,
      action: "member",
      title: user.name,
      detail: `添加了成员「${user.name}」，角色：${ROLE_LABEL[input.role]}`,
    });
    return user;
  });
}

export interface LoginInput {
  handle: string;
  password: string;
  ip: string;
  userAgent: string | null;
}

/** 账号不存在时也拿一个真哈希来算一遍，从耗时上看不出这个用户名有没有被注册 */
let dummyHash: Promise<string> | null = null;
const getDummyHash = (): Promise<string> => (dummyHash ??= hashPassword(randomToken(32)));

export async function login(ctx: AppContext, input: LoginInput): Promise<{ user: UserRow; token: string; expiresAt: number }> {
  const at = now(ctx);
  if (typeof input.handle !== "string" || typeof input.password !== "string") throw new ApiError(400, "请填写用户名和密码");
  if (input.handle.length > 64) throw new ApiError(400, "用户名太长");
  if (input.password.length > PASSWORD_MAX_LENGTH) throw new ApiError(400, `密码最多 ${PASSWORD_MAX_LENGTH} 位`);
  const handle = input.handle.trim().toLowerCase();
  const byAddress = `login:ip:${input.ip}`;
  const byAccount = `login:account:${input.ip}:${handle}`;
  if (ctx.limiter.count(byAddress, at) >= LOGIN_IP_MAX_ATTEMPTS) throw tooManyAttempts();
  if (ctx.limiter.count(byAccount, at) >= LOGIN_MAX_FAILURES) throw tooManyAttempts();
  ctx.limiter.hit(byAddress, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW, at);

  const user = ctx.db.select().from(users).where(eq(users.handle, handle)).get();
  const digest = user?.passwordHash ?? (await getDummyHash());
  const matched = await verifyPassword(digest, input.password);
  if (!user || !matched) {
    ctx.limiter.hit(byAccount, LOGIN_MAX_FAILURES, LOGIN_WINDOW, at);
    throw new ApiError(401, "用户名或密码不正确", "invalid_credentials");
  }
  if (user.status === "disabled") throw new ApiError(403, "这个账号已停用，请联系管理员", "disabled");
  ctx.limiter.clear(byAccount);

  // 顺手清掉过期的会话
  ctx.db.delete(sessions).where(lt(sessions.expiresAt, at)).run();
  const session = createSession(ctx.db, at, user.id, input);
  ctx.db.update(users).set({ lastSeenAt: at }).where(eq(users.id, user.id)).run();
  recordAudit(ctx.db, at, { userId: user.id, action: "login", title: user.name, detail: "登录" });
  return { user: { ...user, lastSeenAt: at }, ...session };
}

/** 建一个新会话，返回明文令牌（只放进 Cookie）和到期时间 */
function createSession(db: Executor, at: number, userId: string, info: { ip: string; userAgent: string | null }) {
  const token = randomToken(32);
  const expiresAt = at + SESSION_TTL;
  db.insert(sessions)
    .values({
      id: `s-${randomId(8)}`,
      userId,
      tokenHash: sha256Hex(token),
      createdAt: at,
      expiresAt,
      userAgent: info.userAgent,
      ip: info.ip,
    })
    .run();
  return { token, expiresAt };
}

/** 注册成功后直接登录 */
export function signInUser(ctx: AppContext, user: UserRow, info: { ip: string; userAgent: string | null }): { token: string; expiresAt: number } {
  const at = now(ctx);
  ctx.db.update(users).set({ lastSeenAt: at }).where(eq(users.id, user.id)).run();
  return createSession(ctx.db, at, user.id, info);
}

export interface ResolvedSession {
  user: UserRow;
  sessionId: string;
  /** 这次请求续了期，要把新期限写回 Cookie */
  renewed: boolean;
  expiresAt: number;
}

/** 拿 Cookie 里的令牌找会话。过期、被停用都算没登录 */
export function resolveSession(ctx: AppContext, token: string): ResolvedSession | null {
  const at = now(ctx);
  const session = ctx.db.select().from(sessions).where(eq(sessions.tokenHash, sha256Hex(token))).get();
  if (!session) return null;
  if (session.expiresAt <= at) {
    ctx.db.delete(sessions).where(eq(sessions.id, session.id)).run();
    return null;
  }
  const user = ctx.db.select().from(users).where(eq(users.id, session.userId)).get();
  // 被停用的成员即使还留着会话也当作没登录
  if (!user || user.status !== "active") return null;

  let expiresAt = session.expiresAt;
  let renewed = false;
  if (expiresAt - at < SESSION_RENEW_BELOW) {
    expiresAt = at + SESSION_TTL;
    ctx.db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id)).run();
    renewed = true;
  }
  if (user.lastSeenAt === null || at - user.lastSeenAt >= LAST_SEEN_INTERVAL) {
    ctx.db.update(users).set({ lastSeenAt: at }).where(eq(users.id, user.id)).run();
    user.lastSeenAt = at;
  }
  return { user, sessionId: session.id, renewed, expiresAt };
}

export function deleteSession(ctx: AppContext, token: string): void {
  ctx.db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(token))).run();
}

/** 停用成员时把它所有的登录都踢掉 */
export function deleteUserSessions(db: Executor, userId: string): void {
  db.delete(sessions).where(eq(sessions.userId, userId)).run();
}

export interface NewApiKey {
  name: string;
  ownerId: string;
  scopes: ApiKeyScope[];
  expiresAt: number | null;
  via: "web" | "device";
}

/** 存一把新密钥。明文只在这第一次返回里出现，库里只有哈希和开头几位 */
export function insertApiKey(db: Executor, at: number, input: NewApiKey): { row: ApiKeyRow; secret: string } {
  const generated = generateApiKey();
  const row: ApiKeyRow = {
    id: `k-${randomId(8)}`,
    name: input.name,
    ownerId: input.ownerId,
    scopes: [...input.scopes],
    prefix: generated.prefix,
    keyHash: generated.keyHash,
    via: input.via,
    createdAt: at,
    expiresAt: input.expiresAt,
    lastUsedAt: null,
    revokedAt: null,
  };
  db.insert(apiKeys).values(row).run();
  return { row, secret: generated.secret };
}

/** 拿密钥明文找出它是谁的。吊销、过期、所有者被停用时都当作无效 */
export function resolveApiKey(ctx: AppContext, secret: string): { user: UserRow; key: ApiKeyRow } | null {
  if (!secret.startsWith(API_KEY_PREFIX)) return null;
  const at = now(ctx);
  const key = ctx.db.select().from(apiKeys).where(eq(apiKeys.keyHash, sha256Hex(secret))).get();
  if (!key || key.revokedAt !== null || (key.expiresAt !== null && key.expiresAt <= at)) return null;
  const user = ctx.db.select().from(users).where(eq(users.id, key.ownerId)).get();
  if (!user || user.status !== "active") return null;
  if (key.lastUsedAt === null || at - key.lastUsedAt >= KEY_LAST_USED_INTERVAL) {
    ctx.db.update(apiKeys).set({ lastUsedAt: at }).where(eq(apiKeys.id, key.id)).run();
    key.lastUsedAt = at;
  }
  return { user, key };
}
