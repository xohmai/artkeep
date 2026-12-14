/* 把各个部分装起来：中间件、路由、静态网页、出错时的统一格式。 */

import { Hono } from "hono";
import type { Context, ErrorHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@artkeep/contract";
import type { Config } from "../config.ts";
import { openDatabase } from "../db/index.ts";
import { DEFAULT_POLL_INTERVAL_MS } from "../core/device.ts";
import { resolveApiKey, resolveSession, type Actor } from "../core/auth.ts";
import type { AppContext } from "../core/context.ts";
import { RateLimiter } from "../core/rate-limit.ts";
import { initSettings } from "../core/settings.ts";
import { LocalStorage } from "../storage/local.ts";
import { clientIp, sessionToken, setSessionCookie, type AppEnv } from "./request.ts";
import { artifactRoutes } from "./routes/artifacts.ts";
import { adminRoutes } from "./routes/admin.ts";
import { authRoutes } from "./routes/auth.ts";
import { deviceRoutes } from "./routes/device.ts";
import { previewRoutes } from "./routes/preview.ts";
import { sharedRoutes } from "./routes/shared.ts";
import { serveWeb } from "./static.ts";

const API_WINDOW_MS = 60_000;
/** 每个地址每分钟最多这么多请求。内网里一个出口地址后面可能很多人，所以放得比较宽 */
const API_MAX_PER_WINDOW = 3000;

export interface AppOptions {
  /** 当前时间，测试里改它来模拟过期 */
  now?: () => number;
  /** CLI 轮询设备码登录结果的最短间隔，测试里调小 */
  devicePollIntervalMs?: number;
}

export interface RunningApp {
  app: Hono<AppEnv>;
  ctx: AppContext;
  close(): void;
}

/** 从请求头和 Cookie 里认出是谁 */
function authenticate(ctx: AppContext, c: Context<AppEnv>): Actor | null {
  const header = c.req.header("authorization");
  if (header?.startsWith("Bearer ")) {
    const found = resolveApiKey(ctx, header.slice(7).trim());
    return found ? { kind: "apiKey", user: found.user, key: found.key, scopes: new Set(found.key.scopes) } : null;
  }
  const token = sessionToken(c);
  if (!token) return null;
  const session = resolveSession(ctx, token);
  if (!session) return null;
  if (session.renewed) c.set("sessionToRefresh", { token, expiresAt: session.expiresAt });
  return { kind: "session", user: session.user, sessionId: session.sessionId };
}

export function createApp(config: Config, options: AppOptions = {}): RunningApp {
  mkdirSync(config.dataDir, { recursive: true });
  const tempDir = join(config.dataDir, "tmp");
  // 上次异常退出可能留下没入库的暂存文件，启动时清空
  rmSync(tempDir, { recursive: true, force: true });
  mkdirSync(tempDir, { recursive: true });

  const db = openDatabase(join(config.dataDir, "artkeep.db"));
  initSettings(db);
  const limiter = new RateLimiter();
  const sweep = setInterval(() => limiter.sweep(), 10 * 60_000);
  sweep.unref();
  const ctx: AppContext = {
    config,
    db,
    limiter,
    storage: new LocalStorage(join(config.dataDir, "files")),
    tempDir,
    devicePollIntervalMs: options.devicePollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    now: options.now ?? (() => Date.now()),
  };
  const configuredHost = config.origin === null ? null : new URL(config.origin).host;

  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("ctx", ctx);
    c.set("actor", null);
    c.set("sessionToRefresh", null);
    const ip = clientIp(c);
    c.set("clientIp", ip);
    const health = c.req.path === "/api/health";
    // 配了对外地址时，Host 对不上的请求一律拒绝，挡掉 DNS 重绑定之类的花招
    if (!health && configuredHost !== null && c.req.header("host") !== configuredHost) {
      return c.json({ error: { code: "unknown_host", message: "请通过配置的地址访问" } }, 403 as ContentfulStatusCode);
    }
    if (!health && !limiter.hit(`api:${ip}`, API_MAX_PER_WINDOW, API_WINDOW_MS, ctx.now())) {
      return c.json({ error: { code: "rate_limited", message: "请求太频繁，请稍后再试" } }, 429 as ContentfulStatusCode);
    }
    c.set("actor", authenticate(ctx, c));
    await next();
    const refresh = c.get("sessionToRefresh");
    if (refresh) setSessionCookie(c, refresh.token, refresh.expiresAt);
    if (!c.res.headers.has("X-Content-Type-Options")) c.header("X-Content-Type-Options", "nosniff");
    if (!c.res.headers.has("Referrer-Policy")) c.header("Referrer-Policy", "same-origin");
    if (!c.res.headers.has("X-Frame-Options")) c.header("X-Frame-Options", "DENY");
  });

  app.get("/api/health", (c) => c.json({ ok: true }));

  app.route("/api", authRoutes());
  app.route("/api", deviceRoutes());
  app.route("/api", artifactRoutes());
  app.route("/api", sharedRoutes());
  app.route("/api", previewRoutes());
  app.route("/api", adminRoutes());

  app.all("/api/*", (c) => c.json({ error: { code: "not_found", message: "接口不存在" } }, 404));

  // 打包好的网页和接口在同一个进程里
  if (config.webDir !== null) {
    const webDir = config.webDir;
    app.get("*", (c) => serveWeb(c, webDir));
  }

  app.notFound((c) => c.text("Not Found", 404));

  const onError: ErrorHandler<AppEnv> = (error, c) => {
    if (error instanceof ApiError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status as ContentfulStatusCode);
    }
    console.error(`[artkeep] ${c.req.method} ${c.req.path} 处理出错：`, error);
    return c.json({ error: { code: "internal", message: "服务端出了点问题，请稍后再试" } }, 500);
  };
  app.onError(onError);

  return {
    app,
    ctx,
    close() {
      clearInterval(sweep);
      db.$client.close();
    },
  };
}
