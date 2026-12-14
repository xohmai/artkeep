/* CLI 的设备码登录：发起、轮询、网页上同意或拒绝、过期。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { deviceCodes } from "../src/db/schema.ts";
import { DAY, ORIGIN, TestClient, addMember, createKey, signUpAdmin, startServer, withKey, type TestServer } from "./helpers.ts";

const USER_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

describe("设备码登录", () => {
  let server: TestServer;
  let admin: TestClient;
  let member: TestClient;
  /** 模拟 CLI：不带着任何凭证 */
  let cli: TestClient;

  const start = async (clientName = "Artkeep CLI 0.1") => {
    const response = await cli.post("/api/auth/device", { json: { clientName } });
    assert.equal(response.status, 200, response.text);
    return response.json();
  };

  const poll = (deviceCode: string) => cli.post("/api/auth/device/poll", { json: { deviceCode } });

  beforeEach(async () => {
    server = startServer();
    admin = await signUpAdmin(server);
    member = await addMember(server, admin, "lisi");
    cli = new TestClient(server.app);
  });

  afterEach(() => {
    server.close();
  });

  it("完整流程：发起、等确认、网页上同意、拿到一把新密钥", async () => {
    const started = await start();
    assert.equal(started.userCode, started.userCode.toUpperCase());
    assert.match(started.userCode, USER_CODE);
    assert.ok(started.deviceCode.length >= 40);
    assert.equal(started.verificationUrl, `${ORIGIN}/device?code=${started.userCode}`);
    assert.equal(started.expiresIn, 600);
    // 库里只有设备码的哈希
    const row = server.ctx.db.select().from(deviceCodes).all()[0];
    assert.equal(row.deviceHash.length, 64);
    assert.ok(!JSON.stringify(row).includes(started.deviceCode));

    const waiting = await poll(started.deviceCode);
    assert.equal(waiting.status, 200);
    assert.deepEqual(waiting.json(), { status: "pending" });

    // 授权页：不登录看不到，也同意不了
    const anonymous = new TestClient(server.app);
    assert.equal((await anonymous.get(`/api/auth/device/${started.userCode}`)).status, 401);
    assert.equal((await anonymous.post(`/api/auth/device/${started.userCode}/approve`, { json: {} })).status, 401);

    const info = await member.get(`/api/auth/device/${started.userCode}`);
    assert.equal(info.status, 200, info.text);
    assert.deepEqual(info.json(), {
      userCode: started.userCode,
      clientName: "Artkeep CLI 0.1",
      status: "pending",
      createdAt: server.clock.now,
      expiresAt: server.clock.now + 600_000,
    });
    // 用户输入时大小写、横杠、空格都随意
    const sloppy = started.userCode.toLowerCase().replace("-", " ");
    assert.equal((await member.get(`/api/auth/device/${encodeURIComponent(sloppy)}`)).status, 200);

    const approved = await member.post(`/api/auth/device/${started.userCode}/approve`, { json: {} });
    assert.equal(approved.status, 200);

    const done = await poll(started.deviceCode);
    assert.equal(done.status, 200, done.text);
    assert.equal(done.json().status, "approved");
    const { key, secret } = done.json();
    assert.match(secret, /^artkeep_ak_[abcdefghjkmnpqrstuvwxyz23456789]{30}$/);
    assert.equal(key.name, "Artkeep CLI 0.1");
    assert.deepEqual(key.scopes, ["publish", "read", "comment"]);
    assert.equal(key.ownerId.length, 10);
    assert.equal(key.expiresAt, server.clock.now + 365 * DAY);
    // 库里的密钥记录里没有明文
    assert.ok(!done.text.includes("keyHash"));

    // 拿这把密钥能干活，身份是点同意的那位成员
    const robot = withKey(server, secret);
    const me = await robot.get("/api/auth/me");
    assert.equal(me.json().user.handle, "lisi");
    assert.equal(me.json().key.name, "Artkeep CLI 0.1");

    // 密钥只发一次：这个登录请求已经作废
    const again = await poll(started.deviceCode);
    assert.equal(again.status, 400);
    assert.equal(again.json().error.code, "invalid_device_code");
    assert.equal((await member.get(`/api/auth/device/${started.userCode}`)).status, 404);

    const audit = await admin.get("/api/admin/audit?category=key");
    assert.equal(audit.json().items[0].detail, "在网页上确认了 CLI 登录，创建了密钥「Artkeep CLI 0.1」");
    assert.equal(audit.json().items[0].userId, key.ownerId);
  });

  it("用户点了拒绝：CLI 拿不到密钥", async () => {
    const started = await start();
    const denied = await member.post(`/api/auth/device/${started.userCode}/deny`, { json: {} });
    assert.equal(denied.status, 200);
    const result = await poll(started.deviceCode);
    assert.deepEqual(result.json(), { status: "denied" });
    assert.equal((await poll(started.deviceCode)).status, 400);
    assert.equal(server.ctx.db.select().from(deviceCodes).all().length, 0);
  });

  it("10 分钟内没人确认就过期", async () => {
    const started = await start();
    server.clock.advance(600_000 - 1000);
    assert.equal((await poll(started.deviceCode)).json().status, "pending");
    server.clock.advance(2000);
    // 过期后网页上不能再同意
    const late = await member.post(`/api/auth/device/${started.userCode}/approve`, { json: {} });
    assert.equal(late.status, 410);
    assert.equal(late.json().error.code, "expired");
    // CLI 这边得知已过期，这个登录请求随之作废
    const expired = await poll(started.deviceCode);
    assert.equal(expired.status, 410);
    assert.equal(expired.json().error.code, "expired");
    assert.equal((await poll(started.deviceCode)).status, 400);
  });

  it("同一个登录请求只能处理一次", async () => {
    const started = await start();
    assert.equal((await member.post(`/api/auth/device/${started.userCode}/approve`, { json: {} })).status, 200);
    const twice = await member.post(`/api/auth/device/${started.userCode}/deny`, { json: {} });
    assert.equal(twice.status, 409);
    assert.equal(twice.json().error.code, "already_decided");
    assert.equal((await member.get(`/api/auth/device/${started.userCode}`)).json().status, "approved");
  });

  it("同意之后、CLI 取走之前成员被停用：拿不到密钥", async () => {
    const started = await start();
    const memberId = (await member.get("/api/auth/session")).json().user.id;
    await member.post(`/api/auth/device/${started.userCode}/approve`, { json: {} });
    await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "disabled" } });
    const blocked = await poll(started.deviceCode);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json().error.code, "disabled");
  });

  it("拿着 API 密钥不能替人同意登录", async () => {
    const started = await start();
    const key = await createKey(admin, { name: "某把密钥", ownerId: (await member.get("/api/auth/session")).json().user.id, scopes: ["publish", "read", "comment"] });
    const robot = withKey(server, key.secret);
    assert.equal((await robot.get(`/api/auth/device/${started.userCode}`)).status, 401);
    assert.equal((await robot.post(`/api/auth/device/${started.userCode}/approve`, { json: {} })).status, 401);
  });

  it("码的格式和来历都要对得上", async () => {
    assert.equal((await member.get("/api/auth/device/ABCD-1234")).status, 400);
    assert.equal((await member.get("/api/auth/device/ABCD-EFGH")).status, 404);
    const unknown = await poll("not-a-device-code");
    assert.equal(unknown.status, 400);
    assert.equal(unknown.json().error.code, "invalid_device_code");
    assert.equal((await cli.post("/api/auth/device/poll", { json: {} })).status, 400);
    const missingName = await cli.post("/api/auth/device", { json: {} });
    assert.equal(missingName.status, 200);
    assert.equal(missingName.json().userCode.length, 9);
  });

  it("轮询得太快会被提醒慢下来", async () => {
    const paced = startServer({}, { devicePollIntervalMs: 5000 });
    try {
      const client = new TestClient(paced.app);
      await signUpAdmin(paced);
      const started = await client.post("/api/auth/device", { json: { clientName: "CLI" } });
      assert.equal(started.json().interval, 5);
      const deviceCode = started.json().deviceCode;
      assert.deepEqual((await client.post("/api/auth/device/poll", { json: { deviceCode } })).json(), { status: "pending" });
      const tooFast = await client.post("/api/auth/device/poll", { json: { deviceCode } });
      assert.equal(tooFast.status, 429);
      assert.equal(tooFast.json().error.code, "slow_down");
      paced.clock.advance(5000);
      assert.deepEqual((await client.post("/api/auth/device/poll", { json: { deviceCode } })).json(), { status: "pending" });
    } finally {
      paced.close();
    }
  });
});
