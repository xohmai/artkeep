/* 账号与登录的安全细节。每个用例用一套全新的数据。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { sessions, users } from "../src/db/schema.ts";
import { DAY, ORIGIN, PASSWORD, TestClient, signUpAdmin, startServer, type TestServer } from "./helpers.ts";

describe("账号与登录", () => {
  let server: TestServer;

  beforeEach(() => {
    server = startServer();
  });

  afterEach(() => {
    server.close();
  });

  it("还没有账号时可以注册，第一个注册的成为管理员，之后默认关闭注册", async () => {
    const guest = new TestClient(server.app);
    const options = await guest.get("/api/auth/options");
    assert.deepEqual(options.json(), { publicSignup: true, needsSetup: true });

    const first = await guest.post("/api/auth/signup", { json: { name: "陈晨", handle: "Chen", password: PASSWORD } });
    assert.equal(first.status, 200);
    assert.equal(first.json().user.role, "admin");
    // 用户名统一存成小写
    assert.equal(first.json().user.handle, "chen");
    assert.equal(first.json().user.status, "active");

    const afterSignup = await guest.get("/api/auth/options");
    assert.deepEqual(afterSignup.json(), { publicSignup: false, needsSetup: false });

    const second = await guest.post("/api/auth/signup", { json: { name: "第二个", handle: "second", password: PASSWORD } });
    assert.equal(second.status, 403);
    assert.equal(second.json().error.code, "signup_closed");
  });

  it("注册成功后直接登录，Cookie 带 HttpOnly、SameSite 和有效期", async () => {
    const guest = new TestClient(server.app);
    const response = await guest.post("/api/auth/signup", { json: { name: "熊", handle: "xiong", password: PASSWORD } });
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie") ?? "";
    assert.match(cookie, /^artkeep_session=[A-Za-z0-9_-]{43};/);
    assert.match(cookie, /Max-Age=1209600/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//);
    // HTTP 站点不加 Secure，否则浏览器不收
    assert.doesNotMatch(cookie, /Secure/);
    assert.ok(guest.cookie);
  });

  it("在 HTTPS 反向代理后面时 Cookie 加上 Secure", async () => {
    const proxied = startServer({ trustProxy: true });
    try {
      const client = await signUpAdmin(proxied);
      // 浏览器看到的地址是 https，所以 Origin 也是 https
      const login = await client.post("/api/auth/login", {
        json: { handle: "admin", password: PASSWORD },
        headers: { origin: "https://localhost", "x-forwarded-proto": "https", "x-forwarded-for": "10.0.0.8" },
      });
      assert.equal(login.status, 200);
      assert.match(login.headers.get("set-cookie") ?? "", /;\s*Secure/);
    } finally {
      proxied.close();
    }
  });

  it("配了对外地址后，Host 对不上的请求一律拒绝", async () => {
    const pinned = startServer({ origin: "http://artkeep.internal:8787" });
    try {
      const wrong = await new TestClient(pinned.app).request("GET", "/api/auth/options", {
        headers: { host: "attacker.example" },
      });
      assert.equal(wrong.status, 403);
      assert.equal(wrong.json().error.code, "unknown_host");
      const right = await new TestClient(pinned.app).request("GET", "/api/auth/options", {
        headers: { host: "artkeep.internal:8787" },
      });
      assert.equal(right.status, 200);
      // 健康检查不挑 Host
      const health = await new TestClient(pinned.app).request("GET", "/api/health", { headers: { host: "127.0.0.1:8787" } });
      assert.equal(health.status, 200);
    } finally {
      pinned.close();
    }
  });

  it("登录：密码错误和账号不存在给一样的答复", async () => {
    await signUpAdmin(server, "chen");
    const wrong = await new TestClient(server.app).post("/api/auth/login", { json: { handle: "chen", password: "wrong-password" } });
    assert.equal(wrong.status, 401);
    const unknown = await new TestClient(server.app).post("/api/auth/login", { json: { handle: "nobody", password: "wrong-password" } });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.json().error.code, wrong.json().error.code);
    assert.equal(unknown.json().error.message, wrong.json().error.message);
    // 用户名不分大小写，首尾空白无所谓
    const ok = await new TestClient(server.app).post("/api/auth/login", { json: { handle: " CHEN ", password: PASSWORD } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json().user.handle, "chen");
  });

  it("退出后登录态没了", async () => {
    const client = await signUpAdmin(server);
    const session = await client.get("/api/auth/session");
    assert.equal(session.json().user.handle, "admin");
    const logout = await client.post("/api/auth/logout");
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/);
    assert.equal(client.cookie, null);
    const afterLogout = await client.get("/api/auth/session");
    assert.equal(afterLogout.json().user, null);
  });

  it("登录只收 JSON", async () => {
    const guest = new TestClient(server.app);
    const form = await guest.request("POST", "/api/auth/login", { headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.equal(form.status, 415);
    assert.equal(form.json().error.code, "unsupported_media_type");
    const broken = await guest.request("POST", "/api/auth/login", { headers: { "content-type": "application/json" } });
    assert.equal(broken.status, 400);
    assert.equal(broken.json().error.code, "bad_json");
  });

  it("带着登录 Cookie 的写操作必须来自本站", async () => {
    const client = await signUpAdmin(server);
    const path = "/api/artifacts/abc/comments";
    const body = { versionNumber: 1, body: "hi" };

    // 只带 Cookie、没有 Origin：拒绝
    const noOrigin = await client.post(path, { json: body, noOrigin: true });
    assert.equal(noOrigin.status, 403);
    assert.equal(noOrigin.json().error.code, "csrf");

    // Origin 是别的网站：拒绝
    const foreign = await client.post(path, { json: body, headers: { origin: "http://evil.example" } });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.json().error.code, "csrf");

    // 浏览器标了跨站：拒绝
    const crossSite = await client.post(path, { json: body, noOrigin: true, headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(crossSite.status, 403);

    // 本站：放行，走到业务校验（工件不存在，所以是 404）
    const sameSite = await client.post(path, { json: body, headers: { origin: ORIGIN, "sec-fetch-site": "same-origin" } });
    assert.equal(sameSite.status, 404);

    // 读操作不挑来源
    const read = await client.get("/api/auth/session", { noOrigin: true });
    assert.equal(read.status, 200);

    // 没有登录 Cookie 的访客不受影响
    const anonymous = await new TestClient(server.app).post("/api/auth/login", { json: { handle: "admin", password: PASSWORD }, noOrigin: true });
    assert.equal(anonymous.status, 200);
  });

  it("同一个地址、同一个账号连续输错 10 次后被拦下，15 分钟后恢复", async () => {
    await signUpAdmin(server, "chen");
    const guest = new TestClient(server.app);
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await guest.post("/api/auth/login", { json: { handle: "chen", password: `wrong-${attempt}` } });
      assert.equal(response.status, 401, `第 ${attempt} 次应该是 401`);
    }
    // 密码对了也不行
    const blocked = await guest.post("/api/auth/login", { json: { handle: "chen", password: PASSWORD } });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json().error.code, "rate_limited");

    server.clock.advance(15 * 60_000 + 1000);
    const recovered = await guest.post("/api/auth/login", { json: { handle: "chen", password: PASSWORD } });
    assert.equal(recovered.status, 200);
  });

  it("登录成功会清掉之前的失败计数", async () => {
    await signUpAdmin(server);
    const guest = new TestClient(server.app);
    for (let attempt = 0; attempt < 9; attempt += 1) {
      await guest.post("/api/auth/login", { json: { handle: "admin", password: "wrong" } });
    }
    const ok = await guest.post("/api/auth/login", { json: { handle: "admin", password: PASSWORD } });
    assert.equal(ok.status, 200);
    // 计数已经清零：再连错 10 次都不会被提前拦下
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await guest.post("/api/auth/login", { json: { handle: "admin", password: `wrong-${attempt}` } });
      assert.equal(response.status, 401, `第 ${attempt} 次应该是 401`);
    }
    const blocked = await guest.post("/api/auth/login", { json: { handle: "admin", password: "wrong-again" } });
    assert.equal(blocked.status, 429);
  });

  it("会话 14 天有效，剩余不到 7 天时自动续期，一直不用才失效", async () => {
    const client = await signUpAdmin(server);
    const first = await client.get("/api/auth/session");
    assert.equal(first.headers.get("set-cookie"), null);

    // 第 6 天：还没到续期的时候
    server.clock.advance(6 * DAY);
    const quiet = await client.get("/api/auth/session");
    assert.equal(quiet.headers.get("set-cookie"), null);

    // 第 8 天：续到第 22 天
    server.clock.advance(2 * DAY);
    const renewed = await client.get("/api/auth/session");
    assert.equal(renewed.json().user.handle, "admin");
    assert.match(renewed.headers.get("set-cookie") ?? "", /Max-Age=1209600/);

    // 第 21 天：还在有效期内，又续到第 35 天
    server.clock.advance(13 * DAY);
    const again = await client.get("/api/auth/session");
    assert.equal(again.json().user.handle, "admin");

    // 之后 15 天没用：失效
    server.clock.advance(15 * DAY);
    const gone = await client.get("/api/auth/session");
    assert.equal(gone.json().user, null);
  });

  it("密码存的是 argon2id 哈希，会话只存令牌的哈希", async () => {
    const guest = new TestClient(server.app);
    const response = await guest.post("/api/auth/signup", { json: { name: "管理员", handle: "admin", password: PASSWORD } });
    assert.equal(response.status, 200);
    const user = server.ctx.db.select().from(users).all()[0];
    assert.match(user.passwordHash, /^\$argon2id\$v=19\$/);
    assert.ok(!user.passwordHash.includes(PASSWORD));
    const session = server.ctx.db.select().from(sessions).all()[0];
    assert.equal(session.tokenHash.length, 64);
    assert.notEqual(session.tokenHash, guest.cookie);
  });

  it("注册信息的格式检查", async () => {
    const admin = await signUpAdmin(server);
    const opened = await admin.patch("/api/admin/settings", { json: { publicSignup: true } });
    assert.equal(opened.status, 200);

    const guest = new TestClient(server.app);
    const cases: [string, Record<string, unknown>, string][] = [
      ["姓名太长", { name: "一".repeat(21), handle: "ok-handle", password: PASSWORD }, "bad_name"],
      ["用户名太短", { name: "甲", handle: "ab", password: PASSWORD }, "bad_handle"],
      ["用户名不能有大写和下划线", { name: "甲", handle: "Bad_Name", password: PASSWORD }, "bad_handle"],
      ["用户名不能以连字符开头", { name: "甲", handle: "-bad", password: PASSWORD }, "bad_handle"],
      ["密码太短", { name: "甲", handle: "ok-handle", password: "short" }, "bad_password"],
      ["姓名不是字符串", { name: 42, handle: "ok-handle", password: PASSWORD }, "bad_request"],
    ];
    for (const [label, body, code] of cases) {
      const response = await guest.post("/api/auth/signup", { json: body });
      assert.equal(response.status, 400, label);
      assert.equal(response.json().error.code, code, label);
    }
    // 已被占用（不分大小写）
    const taken = await guest.post("/api/auth/signup", { json: { name: "甲", handle: "ADMIN", password: PASSWORD } });
    assert.equal(taken.status, 409);
    assert.equal(taken.json().error.code, "handle_taken");
  });

  it("打开公开注册后，新注册的账号是成员", async () => {
    const admin = await signUpAdmin(server);
    await admin.patch("/api/admin/settings", { json: { publicSignup: true } });
    const options = await new TestClient(server.app).get("/api/auth/options");
    assert.deepEqual(options.json(), { publicSignup: true, needsSetup: false });

    const newcomer = new TestClient(server.app);
    const joined = await newcomer.post("/api/auth/signup", { json: { name: "新人", handle: "newcomer", password: PASSWORD } });
    assert.equal(joined.status, 200);
    assert.equal(joined.json().user.role, "member");
    // 登上了，但进不了管理后台
    const denied = await newcomer.get("/api/admin/settings");
    assert.equal(denied.status, 403);
    assert.equal(denied.json().error.code, "forbidden");
  });
});
