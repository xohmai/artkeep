/* CLI 的设备码登录。
   artkeep login 发起请求 → 用户在网页上核对并确认 → CLI 轮询拿到一把新的 API 密钥。
   这把密钥以确认的那个成员的身份行事，权限范围是发布、读取、评论三项。 */

import { ApiError, API_KEY_SCOPES, DAY } from "@artkeep/contract";
import type { DeviceAuthorization, DeviceInfo, DevicePollResult, DeviceStatus } from "@artkeep/contract/types";
import { eq, lt } from "drizzle-orm";
import { deviceCodes, users } from "../db/schema.ts";
import type { DeviceCodeRow, UserRow } from "../db/schema.ts";
import { now, type AppContext } from "./context.ts";
import { insertApiKey } from "./auth.ts";
import { toApiKey } from "./serialize.ts";
import { recordAudit } from "./audit.ts";
import { randomChars, randomToken, sha256Hex, USER_CODE_ALPHABET } from "../lib/crypto.ts";

/** 登录请求 10 分钟内没人确认就作废 */
const DEVICE_TTL = 10 * 60_000;
/** 默认每 5 秒轮询一次 */
export const DEFAULT_POLL_INTERVAL_MS = 5000;
const USER_CODE_LENGTH = 8;
/** CLI 登录拿到的密钥一年后到期，到时重新登录一次 */
const KEY_TTL_DAYS = 365;
/** 给人核对用的码只有这 31 个字符 */
const USER_CODE_RE = new RegExp(`^[${USER_CODE_ALPHABET}]{${USER_CODE_LENGTH}}$`);

/** 每个登录请求上一次被轮询的时间。只用来拦轮询太快的客户端，放在进程内存里就够 */
const lastPoll = new Map<string, number>();

const formatUserCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** 用户在网页上输入的码，大小写、空格、有没有横杠都随意 */
function normalizeUserCode(input: string): string {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!USER_CODE_RE.test(code)) {
    throw new ApiError(400, "登录码是 8 位字母或数字，形如 WDJB-MJHT", "bad_user_code");
  }
  return code;
}

function findDevice(ctx: AppContext, input: string): DeviceCodeRow {
  const code = normalizeUserCode(input);
  const row = ctx.db.select().from(deviceCodes).where(eq(deviceCodes.userCode, code)).get();
  if (!row) throw new ApiError(404, "没有这个登录请求。请核对一下码，或者让 CLI 重新发起", "not_found");
  return row;
}

function statusOf(ctx: AppContext, row: DeviceCodeRow): DeviceStatus {
  if (row.status !== "pending") return row.status;
  return row.expiresAt <= now(ctx) ? "expired" : "pending";
}

/** CLI 发起登录。返回给用户看的码和 CLI 自己留着的设备码 */
export function startDeviceLogin(ctx: AppContext, clientName: unknown): Omit<DeviceAuthorization, "verificationUrl"> {
  const name = (typeof clientName === "string" ? clientName.trim() : "").slice(0, 60) || "Artkeep CLI";
  const at = now(ctx);
  // 顺手清掉过期的请求
  ctx.db.delete(deviceCodes).where(lt(deviceCodes.expiresAt, at)).run();
  const deviceCode = randomToken(32);
  const deviceHash = sha256Hex(deviceCode);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const userCode = randomChars(USER_CODE_LENGTH, USER_CODE_ALPHABET);
    try {
      ctx.db.insert(deviceCodes)
        .values({ deviceHash, userCode, clientName: name, status: "pending", userId: null, createdAt: at, expiresAt: at + DEVICE_TTL })
        .run();
    } catch {
      continue; // 用户码撞了，换一个
    }
    lastPoll.delete(deviceHash);
    return { deviceCode, userCode: formatUserCode(userCode), expiresIn: DEVICE_TTL / 1000, interval: ctx.devicePollIntervalMs / 1000 };
  }
  throw new Error("生成不出不重复的登录码");
}

/** 授权页上显示的信息 */
export function getDeviceStatus(ctx: AppContext, input: string): DeviceInfo {
  const row = findDevice(ctx, input);
  return {
    userCode: formatUserCode(row.userCode),
    clientName: row.clientName,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    status: statusOf(ctx, row),
  };
}

/** 用户点「同意」或「拒绝」 */
export function decideDevice(ctx: AppContext, user: UserRow, input: string, approve: boolean): void {
  const row = findDevice(ctx, input);
  const status = statusOf(ctx, row);
  if (status === "expired") throw new ApiError(410, "这个登录请求已经过期，请让 CLI 重新发起", "expired");
  if (status !== "pending") throw new ApiError(409, "这个登录请求已经处理过了", "already_decided");
  ctx.db.update(deviceCodes).set({ status: approve ? "approved" : "denied", userId: user.id }).where(eq(deviceCodes.deviceHash, row.deviceHash)).run();
}

/** CLI 轮询结果。同意时创建密钥并只发这一次，之后这个登录请求就作废 */
export function pollDevice(ctx: AppContext, deviceCode: unknown): DevicePollResult {
  if (typeof deviceCode !== "string" || deviceCode.length === 0 || deviceCode.length > 200) {
    throw new ApiError(400, "缺少设备码", "bad_request");
  }
  const at = now(ctx);
  const deviceHash = sha256Hex(deviceCode);
  const row = ctx.db.select().from(deviceCodes).where(eq(deviceCodes.deviceHash, deviceHash)).get();
  if (!row) throw new ApiError(400, "这个登录请求不存在或者已经用过，请重新运行 artkeep login", "invalid_device_code");
  const previous = lastPoll.get(deviceHash);
  lastPoll.set(deviceHash, at);
  if (previous !== undefined && at - previous < ctx.devicePollIntervalMs) {
    throw new ApiError(429, "轮询得太快了", "slow_down");
  }
  const status = statusOf(ctx, row);
  if (status === "pending") return { status };

  ctx.db.delete(deviceCodes).where(eq(deviceCodes.deviceHash, deviceHash)).run();
  lastPoll.delete(deviceHash);
  if (status === "expired") throw new ApiError(410, "登录请求已经过期，请重新运行 artkeep login", "expired");
  if (status === "denied") return { status };

  const user = ctx.db.select().from(users).where(eq(users.id, row.userId ?? "")).get();
  if (!user || user.status !== "active") throw new ApiError(403, "这个账号已停用，请联系管理员", "disabled");
  const created = insertApiKey(ctx.db, at, {
    name: row.clientName,
    ownerId: user.id,
    scopes: [...API_KEY_SCOPES],
    expiresAt: at + KEY_TTL_DAYS * DAY,
    via: "device",
  });
  recordAudit(ctx.db, at, { userId: user.id, action: "key", title: created.row.name, detail: `在网页上确认了 CLI 登录，创建了密钥「${created.row.name}」` });
  return { status: "approved", key: toApiKey(created.row), secret: created.secret };
}
