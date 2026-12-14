/* 每个请求都要用的东西：上下文变量的类型、客户端地址、来源校验、读请求体、会话 Cookie。 */

import { ApiError, SESSION_COOKIE } from "@artkeep/contract";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppContext } from "../core/context.ts";
import type { Actor } from "../core/auth.ts";
import { asObject } from "../lib/validate.ts";

export interface AppEnv {
  Variables: {
    ctx: AppContext;
    actor: Actor | null;
    /** 这次请求续了会话期限，要把新期限写回 Cookie */
    sessionToRefresh: { token: string; expiresAt: number } | null;
    clientIp: string;
  };
}

const MAX_JSON_BYTES = 64 * 1024;

export function clientIp(c: Context<AppEnv>): string {
  if (c.get("ctx").config.trustProxy) {
    const forwarded = c.req.header("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress?.replace(/^::ffff:/, "") ?? "unknown";
}

/** 请求是不是 HTTPS：配了对外地址就看地址；在代理后面时看转发头 */
function isHttps(c: Context<AppEnv>): boolean {
  const { origin, trustProxy } = c.get("ctx").config;
  if (origin) return origin.startsWith("https://");
  if (trustProxy) return (c.req.header("x-forwarded-proto")?.split(",")[0].trim() ?? "http") === "https";
  return false;
}

/** 这个请求对应的站点地址 */
export function siteOrigin(c: Context<AppEnv>): string {
  return c.get("ctx").config.origin ?? `${isHttps(c) ? "https" : "http"}://${c.req.header("host") ?? "localhost"}`;
}

const rejected = () => new ApiError(403, "请求不是从本站发出的，已拒绝", "csrf");

/** 挡掉别的网站冒用访客的登录态（CSRF）。
    浏览器发跨站请求时会带 Origin 或 Sec-Fetch-Site，对不上就拒绝。再加上登录 Cookie 是 SameSite=Lax、
    JSON 接口只收 application/json，别的网站的页面构造不出能带着登录态进来的请求 */
export function assertSameOrigin(c: Context<AppEnv>): void {
  const origin = c.req.header("origin");
  if (origin !== undefined) {
    if (origin !== siteOrigin(c)) throw rejected();
    return;
  }
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined) {
    if (site !== "same-origin" && site !== "none") throw rejected();
    return;
  }
  // 既没有 Origin 也没有 Sec-Fetch-Site：不是浏览器发的，或者是很老的浏览器。带着登录 Cookie 的不放过
  if (c.req.header("cookie")?.includes(`${SESSION_COOKIE}=`)) throw rejected();
}

/** 读 JSON 请求体。只收 application/json：别的网站用表单发不出这个类型 */
export async function readJson(c: Context<AppEnv>): Promise<unknown> {
  const type = c.req.header("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "请求体要用 JSON", "unsupported_media_type");
  }
  if (Number(c.req.header("content-length") ?? "0") > MAX_JSON_BYTES) {
    throw new ApiError(413, "请求体太大", "payload_too_large");
  }
  const text = await c.req.text();
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, "请求体太大", "payload_too_large");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "请求体不是合法的 JSON", "bad_json");
  }
}

/** 读 JSON 请求体，并要求它是一个对象 */
export async function readJsonBody(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  return asObject(await readJson(c));
}

export function sessionToken(c: Context<AppEnv>): string | undefined {
  return getCookie(c, SESSION_COOKIE);
}

export function setSessionCookie(c: Context<AppEnv>, token: string, expiresAt: number): void {
  setCookie(c, SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttps(c),
    maxAge: Math.max(0, Math.floor((expiresAt - c.get("ctx").now()) / 1000)),
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: isHttps(c) });
}
