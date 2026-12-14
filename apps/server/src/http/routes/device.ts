/* CLI 设备码登录的接口。发起和轮询不用登录；确认和拒绝要网页登录。 */

import { Hono } from "hono";
import type { Context } from "hono";
import { ApiError } from "@artkeep/contract";
import { decideDevice, getDeviceStatus, pollDevice, startDeviceLogin } from "../../core/device.ts";
import { now } from "../../core/context.ts";
import { assertSameOrigin, readJsonBody, siteOrigin } from "../request.ts";
import type { AppEnv } from "../request.ts";

const WINDOW = 15 * 60_000;
/** 同一地址 15 分钟内最多发起这么多次登录 */
const START_LIMIT = 30;
/** 轮询每 5 秒一次，这个数够同一个出口地址后面十几台机器同时登录 */
const POLL_LIMIT = 3000;

export function deviceRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  /** CLI 发起登录 */
  api.post("/auth/device", async (c) => {
    const ctx = c.get("ctx");
    const ip = c.get("clientIp");
    if (!ctx.limiter.hit(`device:start:${ip}`, START_LIMIT, WINDOW, now(ctx))) {
      throw new ApiError(429, "发起登录太频繁，请 15 分钟后再试", "rate_limited");
    }
    const body = await readJsonBody(c);
    const started = startDeviceLogin(ctx, body.clientName);
    return c.json({ ...started, verificationUrl: `${siteOrigin(c)}/device?code=${started.userCode}` });
  });

  /** CLI 轮询：等确认，或者拿到密钥 */
  api.post("/auth/device/poll", async (c) => {
    const ctx = c.get("ctx");
    const ip = c.get("clientIp");
    if (!ctx.limiter.hit(`device:poll:${ip}`, POLL_LIMIT, WINDOW, now(ctx))) {
      throw new ApiError(429, "轮询太频繁，请 15 分钟后再试", "rate_limited");
    }
    const body = await readJsonBody(c);
    return c.json(pollDevice(ctx, body.deviceCode));
  });

  /** 授权页要显示的信息 */
  api.get("/auth/device/:code", (c) => {
    const actor = c.get("actor");
    if (actor?.kind !== "session") throw new ApiError(401, "请先在网页上登录，再确认这次登录", "unauthorized");
    return c.json(getDeviceStatus(c.get("ctx"), c.req.param("code")));
  });

  const decide = async (c: Context<AppEnv>, approve: boolean) => {
    const actor = c.get("actor");
    if (actor?.kind !== "session") throw new ApiError(401, "请先在网页上登录，再确认这次登录", "unauthorized");
    assertSameOrigin(c);
    await readJsonBody(c);
    decideDevice(c.get("ctx"), actor.user, c.req.param("code") ?? "", approve);
    return c.json({ ok: true });
  };

  api.post("/auth/device/:code/approve", (c) => decide(c, true));
  api.post("/auth/device/:code/deny", (c) => decide(c, false));

  return api;
}
