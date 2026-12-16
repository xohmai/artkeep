/* 管理后台：成员、API 密钥、系统设置、存储用量、操作记录。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { apiKeys, users } from "../src/db/schema.ts";
import { DAY, PASSWORD, TestClient, addMember, createKey, publish, signUpAdmin, startServer, withKey, type TestServer } from "./helpers.ts";

const META = { title: "季度总结", tags: ["财务"] };

describe("管理后台", () => {
  let server: TestServer;
  let admin: TestClient;
  let adminId: string;
  let member: TestClient;
  let memberId: string;

  const user = (handle: string) => {
    const row = server.ctx.db.select().from(users).all().find((item) => item.handle === handle);
    assert.ok(row, `没有这个成员：${handle}`);
    return row;
  };

  const audit = async (suffix = "") => (await admin.get(`/api/admin/audit${suffix}`)).json();

  beforeEach(async () => {
    server = startServer();
    admin = await signUpAdmin(server);
    adminId = user("admin").id;
    member = await addMember(server, admin, "lisi");
    memberId = user("lisi").id;
  });

  afterEach(() => {
    server.close();
  });

  /* ---------- 成员 ---------- */

  it("成员列表按加入顺序排，带工件数和在用密钥数；只有管理员能看", async () => {
    assert.equal((await new TestClient(server.app).get("/api/admin/members")).status, 401);
    const forbidden = await member.get("/api/admin/members");
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json().error.code, "forbidden");

    await publish(member, { meta: META, files: { "a.md": "1" } });
    await createKey(admin, { name: "甲", ownerId: memberId, scopes: ["read"] });
    const second = await createKey(admin, { name: "乙", ownerId: memberId, scopes: ["read"] });
    await admin.delete(`/api/admin/api-keys/${second.key.id}`);
    await createKey(admin, { name: "丙", ownerId: adminId, scopes: ["read"] });

    const response = await admin.get("/api/admin/members");
    assert.equal(response.status, 200);
    const rows = response.json();
    assert.deepEqual(
      rows.map((row: { handle: string; role: string; artifactCount: number; activeKeyCount: number }) => [
        row.handle,
        row.role,
        row.artifactCount,
        row.activeKeyCount,
      ]),
      [
        ["admin", "admin", 0, 1],
        ["lisi", "member", 1, 1],
      ],
    );
    // 列表里不带密码哈希
    assert.ok(!response.text.includes("argon2"));
  });

  it("添加成员：重复的用户名不行，格式要求和自助注册一样", async () => {
    const taken = await admin.post("/api/admin/members", { json: { name: "重名", handle: "LISI", password: PASSWORD, role: "member" } });
    assert.equal(taken.status, 409);
    assert.equal(taken.json().error.code, "handle_taken");
    const short = await admin.post("/api/admin/members", { json: { name: "密码短", handle: "shortpw", password: "123", role: "member" } });
    assert.equal(short.status, 400);
    assert.equal(short.json().error.code, "bad_password");
    const badRole = await admin.post("/api/admin/members", { json: { name: "角色不对", handle: "badrole", password: PASSWORD, role: "owner" } });
    assert.equal(badRole.status, 400);
    assert.equal(badRole.json().error.code, "bad_role");
    // 成员不能添加成员
    const denied = await member.post("/api/admin/members", { json: { name: "越权", handle: "nope", password: PASSWORD, role: "member" } });
    assert.equal(denied.status, 403);
    assert.equal(user("lisi").handle, "lisi");
  });

  it("管理员可以添加另一位管理员；被降级的人立刻失去管理权限", async () => {
    const other = await addMember(server, admin, "wangwu", "admin");
    const otherId = user("wangwu").id;
    assert.equal((await other.get("/api/admin/members")).status, 200);

    const demoted = await admin.patch(`/api/admin/members/${otherId}`, { json: { role: "member" } });
    assert.equal(demoted.status, 200, demoted.text);
    assert.equal(demoted.json().role, "member");
    // 他的登录还有效，但已经不是管理员了
    assert.equal((await other.get("/api/admin/members")).status, 403);
    // 重新升回去也一样立刻生效
    await admin.patch(`/api/admin/members/${otherId}`, { json: { role: "admin" } });
    assert.equal((await other.get("/api/admin/members")).status, 200);

    const record = await audit("?category=member");
    // 最新的三条是这次测试做的（前面还有初始化和添加李四两条）
    assert.deepEqual(
      record.items.slice(0, 3).map((entry: { detail: string }) => entry.detail),
      ["把「成员wangwu」设为管理员", "把「成员wangwu」改为成员", "添加了成员「成员wangwu」，角色：管理员"],
    );
  });

  it("不能降级或停用自己；什么都没改时不记操作记录", async () => {
    const selfDemote = await admin.patch(`/api/admin/members/${adminId}`, { json: { role: "member" } });
    assert.equal(selfDemote.status, 400);
    assert.equal(selfDemote.json().error.code, "self");
    const selfDisable = await admin.patch(`/api/admin/members/${adminId}`, { json: { status: "disabled" } });
    assert.equal(selfDisable.status, 400);
    assert.equal(selfDisable.json().error.code, "self");

    // 角色和状态都没变：不报错，也不记（这时只有初始化和添加李四两条）
    const noop = await admin.patch(`/api/admin/members/${memberId}`, { json: { role: "member", status: "active" } });
    assert.equal(noop.status, 200);
    assert.equal((await audit("?category=member")).total, 2);

    const unknown = await admin.patch("/api/admin/members/u-nope", { json: { status: "disabled" } });
    assert.equal(unknown.status, 404);
    const badStatus = await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "sleeping" } });
    assert.equal(badStatus.status, 400);
    // 成员不能改别人
    assert.equal((await member.patch(`/api/admin/members/${adminId}`, { json: { status: "disabled" } })).status, 403);
  });

  it("停用成员：登录立刻失效，密钥也跟着失效，重新启用后恢复", async () => {
    const key = await createKey(admin, { name: "李四的机器人", ownerId: memberId, scopes: ["publish", "read"] });
    const robot = withKey(server, key.secret);
    assert.equal((await robot.get("/api/auth/me")).status, 200);
    assert.equal((await member.get("/api/auth/session")).json().user.status, "active");

    const disabled = await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "disabled" } });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.json().status, "disabled");
    // 登录态没了，密钥也用不了，也登不回去
    assert.equal((await member.get("/api/auth/session")).json().user, null);
    assert.equal((await robot.get("/api/auth/me")).status, 401);
    const relogin = await new TestClient(server.app).post("/api/auth/login", { json: { handle: "lisi", password: PASSWORD } });
    assert.equal(relogin.status, 403);
    assert.equal(relogin.json().error.code, "disabled");

    const enabled = await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "active" } });
    assert.equal(enabled.json().status, "active");
    assert.equal((await robot.get("/api/auth/me")).status, 200);
    const back = await new TestClient(server.app).post("/api/auth/login", { json: { handle: "lisi", password: PASSWORD } });
    assert.equal(back.status, 200);

    const record = await audit("?category=member");
    assert.deepEqual(
      record.items.slice(0, 2).map((entry: { detail: string }) => entry.detail),
      ["重新启用了成员「成员lisi」", "停用了成员「成员lisi」"],
    );
  });

  /* ---------- API 密钥 ---------- */

  it("创建密钥：明文只出现一次，列表里只有前缀", async () => {
    const created = await admin.post("/api/admin/api-keys", {
      json: { name: "周报机器人", ownerId: memberId, scopes: ["publish", "read", "comment", "read"], expiresDays: 90 },
    });
    assert.equal(created.status, 200, created.text);
    const { key, secret } = created.json();
    assert.match(secret, /^artkeep_ak_[abcdefghjkmnpqrstuvwxyz23456789]{30}$/);
    // 权限去重，顺序固定
    assert.deepEqual(key.scopes, ["publish", "read", "comment"]);
    assert.equal(key.prefix, `${secret.slice(0, 17)}…`);
    assert.equal(key.ownerId, memberId);
    assert.equal(key.expiresAt, key.createdAt + 90 * DAY);
    assert.equal(key.lastUsedAt, null);
    assert.equal(key.revokedAt, null);

    const list = await admin.get("/api/admin/api-keys");
    assert.equal(list.status, 200);
    assert.ok(!list.text.includes(secret));
    assert.equal(list.json()[0].prefix, key.prefix);
    // 库里只有哈希
    const row = server.ctx.db.select().from(apiKeys).all()[0];
    assert.equal(row.keyHash.length, 64);
    assert.ok(!JSON.stringify(row).includes(secret.slice(11)));

    const record = await audit("?category=key");
    assert.equal(record.items[0].detail, "为「成员lisi」创建了密钥「周报机器人」");
  });

  it("创建密钥的格式检查", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: "", ownerId: memberId, scopes: ["read"], expiresDays: null }, "bad_name"],
      [{ name: "名".repeat(31), ownerId: memberId, scopes: ["read"], expiresDays: null }, "bad_name"],
      [{ name: "没有所有者", ownerId: "u-nope", scopes: ["read"], expiresDays: null }, "bad_owner"],
      [{ name: "没有权限", ownerId: memberId, scopes: [], expiresDays: null }, "bad_scopes"],
      [{ name: "权限不认识", ownerId: memberId, scopes: ["admin"], expiresDays: null }, "bad_scopes"],
      [{ name: "期限不对", ownerId: memberId, scopes: ["read"], expiresDays: 0 }, "bad_request"],
    ];
    for (const [body, code] of cases) {
      const response = await admin.post("/api/admin/api-keys", { json: body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(response.json().error.code, code, JSON.stringify(body));
    }
    // 成员不能创建密钥
    const denied = await member.post("/api/admin/api-keys", { json: { name: "自己建", ownerId: memberId, scopes: ["read"], expiresDays: null } });
    assert.equal(denied.status, 403);

    await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "disabled" } });
    const disabledOwner = await admin.post("/api/admin/api-keys", { json: { name: "停用的人", ownerId: memberId, scopes: ["read"], expiresDays: null } });
    assert.equal(disabledOwner.status, 400);
    assert.equal(disabledOwner.json().error.code, "owner_disabled");
  });

  it("密钥以所有者的身份行事；所有者被停用时失效，重新启用后恢复", async () => {
    const limited = await createKey(admin, { name: "李四的", ownerId: memberId, scopes: ["publish", "read", "comment"], expiresDays: 30 });
    const robot = withKey(server, limited.secret);

    const me = await robot.get("/api/auth/me");
    assert.equal(me.json().user.handle, "lisi");
    assert.equal(me.json().key.name, "李四的");
    const published = await publish(robot, { meta: META, files: { "a.md": "1" } });
    assert.equal(published.status, 200);
    assert.equal(published.json().createdById, memberId);
    // 最近使用时间记上了
    const row = (await admin.get("/api/admin/api-keys")).json().find((item: { id: string }) => item.id === limited.key.id);
    assert.equal(row.lastUsedAt, server.clock.now);

    await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "disabled" } });
    assert.equal((await robot.get("/api/auth/me")).status, 401);
    await admin.patch(`/api/admin/members/${memberId}`, { json: { status: "active" } });
    assert.equal((await robot.get("/api/auth/me")).status, 200);
  });

  it("吊销后的密钥立刻不能用；重复吊销不改时间，也不重复记", async () => {
    const limited = await createKey(admin, { name: "记账", ownerId: memberId, scopes: ["publish", "read"] });
    const robot = withKey(server, limited.secret);
    assert.equal((await robot.get("/api/auth/me")).status, 200);

    const revoked = await admin.delete(`/api/admin/api-keys/${limited.key.id}`);
    assert.equal(revoked.status, 200);
    assert.equal(revoked.json().revokedAt, server.clock.now);
    assert.equal((await robot.get("/api/auth/me")).status, 401);
    assert.equal((await publish(robot, { meta: META, files: { "a.md": "1" } })).status, 401);

    const again = await admin.delete(`/api/admin/api-keys/${limited.key.id}`);
    assert.equal(again.json().revokedAt, revoked.json().revokedAt);
    const record = await audit("?category=key");
    assert.equal(record.total, 2);
    assert.deepEqual(
      record.items.map((entry: { detail: string }) => entry.detail),
      ["吊销了「成员lisi」的密钥「记账」", "为「成员lisi」创建了密钥「记账」"],
    );

    assert.equal((await admin.delete("/api/admin/api-keys/k-nope")).status, 404);
    // 成员不能吊销
    assert.equal((await member.delete(`/api/admin/api-keys/${limited.key.id}`)).status, 403);
  });

  it("到期的密钥不能再用了", async () => {
    const limited = await createKey(admin, { name: "短期的", ownerId: memberId, scopes: ["read"], expiresDays: 30 });
    const robot = withKey(server, limited.secret);
    assert.equal((await robot.get("/api/auth/me")).status, 200);
    server.clock.advance(30 * DAY - 1000);
    assert.equal((await robot.get("/api/auth/me")).status, 200);
    server.clock.advance(2000);
    assert.equal((await robot.get("/api/auth/me")).status, 401);
  });

  it("密钥明文格式不对、或者根本不是密钥的，都当作没登录", async () => {
    const bogus = withKey(server, "artkeep_ak_" + "x".repeat(30));
    assert.equal((await bogus.get("/api/auth/me")).status, 401);
    const notKey = withKey(server, PASSWORD);
    assert.equal((await notKey.get("/api/auth/me")).status, 401);
    // 既带了无效密钥又带了有效 Cookie：以密钥为准，不当成已登录
    const both = await admin.request("GET", "/api/auth/me", { headers: { authorization: "Bearer nope" } });
    assert.equal(both.status, 401);
  });

  /* ---------- 系统设置 ---------- */

  it("设置：默认值、修改后的校验、生效范围和操作记录", async () => {
    const initial = await admin.get("/api/admin/settings");
    assert.deepEqual(initial.json(), {
      publicSignup: false,
      defaultVisibility: "private",
      limits: { maxFileSize: 100 * 1024 * 1024, maxVersionSize: 1024 ** 3, maxFilesPerVersion: 500 },
    });
    assert.equal((await member.get("/api/admin/settings")).status, 403);

    const updated = await admin.patch("/api/admin/settings", {
      json: { limits: { maxFileSize: 5 * 1024 * 1024 } },
    });
    assert.equal(updated.status, 200, updated.text);
    // 只传了一项，其它两项不变
    assert.deepEqual(updated.json().limits, { maxFileSize: 5 * 1024 * 1024, maxVersionSize: 1024 ** 3, maxFilesPerVersion: 500 });
    // 新限制立刻作用到发布上
    const tooBig = await publish(member, { meta: META, files: { "big.bin": new Uint8Array(5 * 1024 * 1024 + 1) } });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.json().error.code, "file_too_large");
    assert.match(tooBig.json().error.message, /5\.0 MB/);
    // 库概况里的限制也跟着变，成员能看到
    assert.equal((await member.get("/api/meta")).json().limits.maxFileSize, 5 * 1024 * 1024);

    const cases: [unknown, string][] = [
      [{ limits: { maxFileSize: 0 } }, "bad_limits"],
      [{ limits: { maxFileSize: -1 } }, "bad_limits"],
      [{ limits: { maxFilesPerVersion: "many" } }, "bad_limits"],
      [{ limits: { maxFilesPerVersion: true } }, "bad_limits"],
      [{ limits: { maxFileSize: 2, maxVersionSize: 1 } }, "bad_limits"],
      [{ limits: "big" }, "bad_request"],
      [{ publicSignup: "yes" }, "bad_request"],
      [{ defaultVisibility: "public" }, "bad_request"],
    ];
    for (const [body, code] of cases) {
      const response = await admin.patch("/api/admin/settings", { json: body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(response.json().error.code, code, JSON.stringify(body));
    }
    // 被拒绝的修改没有生效
    assert.equal((await admin.get("/api/admin/settings")).json().limits.maxFileSize, 5 * 1024 * 1024);

    const opened = await admin.patch("/api/admin/settings", { json: { publicSignup: true } });
    assert.equal(opened.json().publicSignup, true);
    assert.equal((await new TestClient(server.app).get("/api/auth/options")).json().publicSignup, true);
    // 关掉之后登录页不再提供注册入口
    await admin.patch("/api/admin/settings", { json: { publicSignup: false } });
    const newcomer = await new TestClient(server.app).post("/api/auth/signup", { json: { name: "新人", handle: "newcomer", password: PASSWORD } });
    assert.equal(newcomer.status, 403);

    // 切换默认可见范围并生效到之后新建的工件
    const toTeam = await admin.patch("/api/admin/settings", { json: { defaultVisibility: "team" } });
    assert.equal(toTeam.status, 200);
    assert.equal(toTeam.json().defaultVisibility, "team");
    assert.equal((await member.get("/api/meta")).json().defaultVisibility, "team");
    const createdTeam = await publish(member, { meta: META, files: { "a.md": "ok" } });
    assert.equal(createdTeam.status, 200);
    assert.equal(createdTeam.json().visibility, "team");
    await admin.patch("/api/admin/settings", { json: { defaultVisibility: "private" } });
    const createdPrivate = await publish(member, { meta: META, files: { "a.md": "ok" } });
    assert.equal(createdPrivate.json().visibility, "private");

    const record = await audit("?category=settings");
    assert.deepEqual(
      record.items.map((entry: { detail: string }) => entry.detail),
      [
        "默认可见范围 团队可见 → 仅自己可见",
        "默认可见范围 仅自己可见 → 团队可见",
        "关闭了公开注册",
        "打开了公开注册",
        "单个文件上限 100 MB → 5.0 MB",
      ],
    );
  });

  /* ---------- 存储用量 ---------- */

  it("存储用量：按项目和类型汇总，配额取自配置", async () => {
    await publish(admin, { meta: { ...META, projectName: "财务" }, files: { "a.md": "12345", "b.csv": "1234567890" } });
    await publish(member, { meta: { title: "没有项目", tags: [] }, files: { "c.bin": "12" } });
    const response = await admin.get("/api/admin/storage");
    assert.equal(response.status, 200);
    const usage = response.json();
    assert.equal(usage.usedBytes, 17);
    assert.equal(usage.files, 3);
    assert.equal(usage.versions, 2);
    assert.equal(usage.quotaBytes, 20 * 1024 ** 3);
    assert.deepEqual(
      usage.byProject.map((item: { name: string; bytes: number }) => [item.name, item.bytes]),
      [
        ["财务", 15],
        ["未归入项目", 2],
      ],
    );
    assert.deepEqual(
      usage.byKind.map((item: { kind: string; bytes: number }) => [item.kind, item.bytes]),
      [
        ["csv", 10],
        ["markdown", 5],
        ["other", 2],
      ],
    );
    assert.equal((await member.get("/api/admin/storage")).status, 403);
  });

  /* ---------- 操作记录 ---------- */

  it("操作记录：分类计数、按分类、成员、关键词筛选和分页", async () => {
    const artifact = (await publish(member, { meta: META, files: { "a.md": "1" } })).json();
    await publish(admin, { meta: { message: "第二次" }, files: { "a.md": "2" } }, artifact.id);
    const share = (await member.post(`/api/artifacts/${artifact.id}/shares`, { json: { expiresDays: null, passphrase: null, allowDownload: true } })).json();
    await admin.delete(`/api/artifacts/${artifact.id}/shares/${share.id}`);
    const doomed = (await publish(member, { meta: { title: "要删的", tags: [] }, files: { "a.md": "1" } })).json();
    await member.delete(`/api/artifacts/${doomed.id}`);
    const limited = await createKey(admin, { name: "记账", ownerId: memberId, scopes: ["read"] });
    await admin.delete(`/api/admin/api-keys/${limited.key.id}`);
    await admin.patch("/api/admin/settings", { json: { publicSignup: true } });
    await new TestClient(server.app).post("/api/auth/login", { json: { handle: "lisi", password: PASSWORD } });

    const all = await audit();
    // 追加版本算发布，撤回算分享
    assert.deepEqual(all.counts, { publish: 3, delete: 1, share: 2, member: 2, key: 2, settings: 1, login: 2 });
    assert.equal(all.total, 13);
    assert.equal(all.items.length, 13);
    // 新的在前，最新的一个是登录
    assert.equal(all.items[0].action, "login");
    assert.equal(all.items[0].title, "成员lisi");

    // 按分类
    assert.equal((await audit("?category=publish")).total, 3);
    assert.equal((await audit("?category=share")).total, 2);
    assert.equal((await audit("?category=delete")).total, 1);
    assert.deepEqual([...new Set((await audit("?category=publish")).items.map((entry: { action: string }) => entry.action))].sort(), ["append", "publish"]);
    assert.equal((await audit("?category=nope")).total, 13);

    // 按成员：他做的操作（登录两次、发布两次、分享、删除），不是记在他名下的操作
    assert.equal((await audit(`?userId=${memberId}`)).total, 6);
    assert.equal((await audit("?userId=u-nope")).total, 0);

    // 关键词搜标题、说明和操作人的名字
    assert.equal((await audit("?q=%E5%AD%A3%E5%BA%A6%E6%80%BB%E7%BB%93")).total, 4);
    assert.equal((await audit("?q=%E8%AE%B0%E8%B4%A6")).total, 2);
    assert.equal((await audit("?q=%E6%88%90%E5%91%98lisi")).total, 9);
    assert.equal((await audit("?q=")).total, 13);

    // 分页
    const page1 = await audit("?limit=5");
    assert.equal(page1.items.length, 5);
    assert.equal(page1.total, 13);
    assert.ok(page1.items[0].at >= page1.items[4].at);
    const page3 = await audit("?limit=5&offset=10");
    assert.equal(page3.items.length, 3);
    // 最旧的一条是初始化站点
    assert.equal(page3.items[2].action, "member");
    assert.equal(page3.items[2].detail, "初始化站点时创建的管理员账号");

    // 工件被删之后，它的记录还在，只是没有可点进去的工件了
    const deleted = (await audit("?category=delete")).items[0];
    assert.equal(deleted.title, "要删的");
    assert.equal(deleted.artifactId, undefined);

    assert.equal((await member.get("/api/admin/audit")).status, 403);
  });
});
