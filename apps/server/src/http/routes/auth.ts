/* 账号相关的接口：会话、登录、注册、退出，以及 CLI 用令牌登录时的自我确认。 */

import { Hono } from "hono";
import type { Context } from "hono";
import { users } from "../../db/schema.ts";
import { login, signInUser, signUp, deleteSession } from "../../core/auth.ts";
import { requireUser } from "../../core/policy.ts";
import { getSettings } from "../../core/settings.ts";
import { toApiKey, toUser } from "../../core/serialize.ts";
import { asString } from "../../lib/validate.ts";
import type { AppEnv } from "../request.ts";
import { assertSameOrigin, clearSessionCookie, readJsonBody, sessionToken, setSessionCookie } from "../request.ts";

const clientOf = (c: Context<AppEnv>) => ({ ip: c.get("clientIp"), userAgent: c.req.header("user-agent")?.slice(0, 200) ?? null });

export function authRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/auth/session", (c) => {
    const actor = c.get("actor");
    return c.json({ user: actor ? toUser(actor.user) : null, via: actor?.kind ?? null });
  });

  /** 登录页要知道的事：能不能自助注册，站点是不是还没有账号 */
  api.get("/auth/options", (c) => {
    const ctx = c.get("ctx");
    const needsSetup = ctx.db.select({ id: users.id }).from(users).limit(1).get() === undefined;
    return c.json({ publicSignup: needsSetup || getSettings(ctx.db).publicSignup, needsSetup });
  });

  api.post("/auth/login", async (c) => {
    assertSameOrigin(c);
    const body = await readJsonBody(c);
    const result = await login(c.get("ctx"), {
      handle: asString(body.handle, "用户名"),
      password: asString(body.password, "密码"),
      ...clientOf(c),
    });
    setSessionCookie(c, result.token, result.expiresAt);
    return c.json({ user: toUser(result.user) });
  });

  api.post("/auth/signup", async (c) => {
    assertSameOrigin(c);
    const body = await readJsonBody(c);
    const user = await signUp(c.get("ctx"), {
      name: asString(body.name, "姓名"),
      handle: asString(body.handle, "用户名"),
      password: asString(body.password, "密码"),
    });
    const session = signInUser(c.get("ctx"), user, clientOf(c));
    setSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toUser(user) });
  });

  api.post("/auth/logout", (c) => {
    assertSameOrigin(c);
    const token = sessionToken(c);
    if (token) deleteSession(c.get("ctx"), token);
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  /** CLI 用令牌登录后拿它确认令牌是谁的、还有没有效 */
  api.get("/auth/me", (c) => {
    const actor = c.get("actor");
    const user = requireUser(actor);
    return c.json({ user: toUser(user), key: actor?.kind === "apiKey" ? toApiKey(actor.key) : null });
  });

  return api;
}
