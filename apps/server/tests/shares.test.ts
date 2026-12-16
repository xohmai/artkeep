/* 公开分享：创建、口令、取内容凭证、到期、撤回、限流。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { shares } from "../src/db/schema.ts";
import { DAY, HOUR, TestClient, addMember, makeKeyClient, publish, signUpAdmin, startServer, type TestServer } from "./helpers.ts";

const META = { title: "季度总结", description: "给同事看的", tags: [], visibility: "team" };

describe("分享", () => {
  let server: TestServer;
  let admin: TestClient;
  let member: TestClient;
  let artifactId: string;
  /** 最新版本的文件 ID */
  let fileId: string;

  const createShare = (client: TestClient, body: Record<string, unknown>, id = artifactId) =>
    client.post(`/api/artifacts/${id}/shares`, { json: body });

  const open = (token: string, body: Record<string, unknown> = {}) =>
    new TestClient(server.app).post(`/api/shared/${token}/access`, { json: body });

  const sharedContent = (token: string, query = "", headers: Record<string, string> = {}) =>
    new TestClient(server.app).get(`/api/shared/${token}/files/${fileId}/content${query}`, { headers });

  beforeEach(async () => {
    server = startServer();
    admin = await signUpAdmin(server);
    member = await addMember(server, admin, "lisi");
    const first = await publish(admin, { meta: META, files: { "README.md": "v1\n" } });
    artifactId = first.json().id;
    // 发一个新版本，分享页只展示它
    const second = await publish(member, { meta: { message: "v2" }, files: { "README.md": "v2\n" } }, artifactId);
    fileId = second.json().versions[1].files[0].id;
  });

  afterEach(() => {
    server.close();
  });

  it("创建分享：口令只存哈希，响应里只说有没有口令", async () => {
    const withPassphrase = await createShare(admin, { expiresDays: 7, passphrase: " letmein ", allowDownload: false });
    assert.equal(withPassphrase.status, 200, withPassphrase.text);
    const share = withPassphrase.json();
    assert.equal(share.hasPassphrase, true);
    assert.equal(share.allowDownload, false);
    assert.equal(share.createdById.length, 10);
    assert.match(share.token, /^[a-z0-9]{16}$/);
    assert.equal(share.expiresAt, share.createdAt + 7 * DAY);
    assert.equal(share.visitCount, 0);
    assert.equal(share.revokedAt, null);
    // 响应里任何地方都没有口令
    assert.ok(!withPassphrase.text.includes("letmein"));

    const forever = await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true });
    assert.equal(forever.json().hasPassphrase, false);
    assert.equal(forever.json().expiresAt, null);

    const rows = server.ctx.db.select().from(shares).all();
    assert.equal(rows.length, 2);
    assert.match(rows[0].passphraseHash ?? "", /^\$argon2id\$/);
    assert.ok(!rows[0].passphraseHash?.includes("letmein"));
    assert.equal(rows[1].passphraseHash, null);

    // 详情页能看到分享；操作记录里写的是「带口令」
    const detail = await admin.get(`/api/artifacts/${artifactId}`);
    assert.equal(detail.json().shares.length, 2);
    const audit = await admin.get("/api/admin/audit?category=share");
    assert.deepEqual(
      audit.json().items.map((entry: { detail: string }) => entry.detail),
      ["创建了分享链接，允许下载", "创建了带口令的分享链接"],
    );

    const unknown = await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true }, "zzzzzz");
    assert.equal(unknown.status, 404);
  });

  it("创建分享的格式检查，以及密钥要有发布权限", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ expiresDays: 0, passphrase: null, allowDownload: true }, "bad_request"],
      [{ expiresDays: -3, passphrase: null, allowDownload: true }, "bad_request"],
      [{ expiresDays: 1.5, passphrase: null, allowDownload: true }, "bad_request"],
      [{ expiresDays: "7", passphrase: null, allowDownload: true }, "bad_request"],
      [{ expiresDays: null, passphrase: "x".repeat(65), allowDownload: true }, "bad_passphrase"],
      [{ expiresDays: null, passphrase: null, allowDownload: "yes" }, "bad_request"],
    ];
    for (const [body, code] of cases) {
      const response = await createShare(member, body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(response.json().error.code, code, JSON.stringify(body));
    }

    const reader = await makeKeyClient(server, admin, "lisi", ["read"]);
    const denied = await createShare(reader, { expiresDays: null, passphrase: null, allowDownload: true });
    assert.equal(denied.status, 403);
    assert.equal(denied.json().error.code, "missing_scope");
    // 成员可以分享别人的工件
    const ok = await createShare(member, { expiresDays: null, passphrase: null, allowDownload: true });
    assert.equal(ok.status, 200);
  });

  it("打开分享：不带口令的链接直接能开，只展示最新版本", async () => {
    const share = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true })).json();
    const response = await open(share.token);
    assert.equal(response.status, 200, response.text);
    const shared = response.json();
    assert.equal(shared.artifact.id, artifactId);
    assert.equal(shared.artifact.title, "季度总结");
    assert.equal(shared.artifact.versions.length, 1);
    assert.equal(shared.artifact.versions[0].number, 2);
    assert.equal(shared.creatorName, "管理员");
    assert.equal(shared.allowDownload, true);
    assert.equal(shared.expiresAt, null);
    assert.match(shared.accessKey, /^[a-z0-9]{16}\.\d+\.[A-Za-z0-9_-]{43}$/);
    // 打开分享页不需要登录，也不写操作记录
    const before = (await admin.get("/api/admin/audit")).json().total;
    const second = await open(share.token);
    assert.equal(second.status, 200);
    assert.equal((await admin.get("/api/admin/audit")).json().total, before);

    // 每打开一次记一次访问
    const detail = await admin.get(`/api/artifacts/${artifactId}`);
    assert.equal(detail.json().shares[0].visitCount, 2);
    assert.equal(detail.json().shares[0].lastVisitedAt, server.clock.now);
  });

  it("带口令的链接：没有口令 403，口令错了 401，对了才给看", async () => {
    const share = (await createShare(admin, { expiresDays: null, passphrase: "letmein", allowDownload: true })).json();
    const missing = await open(share.token);
    assert.equal(missing.status, 403);
    assert.equal(missing.json().error.code, "passphrase_required");
    const wrong = await open(share.token, { passphrase: "nope" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json().error.code, "invalid_passphrase");
    // 首尾空白不算，大小写要一致
    const spaced = await open(share.token, { passphrase: "  letmein  " });
    assert.equal(spaced.status, 200);
    assert.equal((await open(share.token, { passphrase: "LETMEIN" })).status, 401);
    // 错的那几次不算访问
    const detail = await admin.get(`/api/artifacts/${artifactId}`);
    assert.equal(detail.json().shares[0].visitCount, 1);
  });

  it("取内容：凭证和口令头都行；凭证只对本条链接、在有效期内有用", async () => {
    const share = (await createShare(admin, { expiresDays: null, passphrase: "letmein", allowDownload: true })).json();
    const accessKey = (await open(share.token, { passphrase: "letmein" })).json().accessKey;

    // 不带任何凭证：要口令
    const none = await sharedContent(share.token);
    assert.equal(none.status, 403);
    assert.equal(none.json().error.code, "passphrase_required");

    const byKey = await sharedContent(share.token, `?k=${accessKey}`);
    assert.equal(byKey.status, 200);
    assert.equal(byKey.text, "v2\n");
    assert.equal(byKey.headers.get("cache-control"), "private, max-age=3600");

    const byHeader = await sharedContent(share.token, "", { "x-artkeep-passphrase": "letmein" });
    assert.equal(byHeader.status, 200);

    const wrongKey = await sharedContent(share.token, "?k=forged");
    assert.equal(wrongKey.status, 403);
    // 篡改凭证里的到期时间也过不了
    const parts = accessKey.split(".");
    const tampered = await sharedContent(share.token, `?k=${parts[0]}.${Number(parts[1]) + DAY}.${parts[2]}`);
    assert.equal(tampered.status, 403);

    // 取内容不算一次访问
    const detail = await admin.get(`/api/artifacts/${artifactId}`);
    assert.equal(detail.json().shares[0].visitCount, 1);

    // 不带口令的链接：凭证不是必需的
    const openShare = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true })).json();
    assert.equal((await sharedContent(openShare.token)).text, "v2\n");
  });

  it("凭证最多管 12 小时，而且不会超过链接自己的有效期", async () => {
    const short = (await createShare(admin, { expiresDays: 1, passphrase: "pw", allowDownload: true })).json();
    const accessKey = (await open(short.token, { passphrase: "pw" })).json().accessKey;
    // 链接还有一天，凭证只给 12 小时
    const expiresAt = Number(accessKey.split(".")[1]);
    assert.equal(expiresAt, server.clock.now + 12 * HOUR);

    server.clock.advance(11 * HOUR);
    assert.equal((await sharedContent(short.token, `?k=${accessKey}`)).status, 200);
    server.clock.advance(2 * HOUR);
    const expiredKey = await sharedContent(short.token, `?k=${accessKey}`);
    assert.equal(expiredKey.status, 403);
    // 链接本身还有效，重新输口令能拿到新凭证
    assert.equal((await open(short.token, { passphrase: "pw" })).status, 200);
  });

  it("到期后显示「链接已失效」", async () => {
    const share = (await createShare(admin, { expiresDays: 1, passphrase: null, allowDownload: true })).json();
    assert.equal((await open(share.token)).status, 200);
    const accessKey = (await open(share.token)).json().accessKey;

    server.clock.advance(DAY - 1000);
    assert.equal((await open(share.token)).status, 200);
    server.clock.advance(2000);
    const expired = await open(share.token);
    assert.equal(expired.status, 410);
    assert.equal(expired.json().error.code, "expired");
    const content = await sharedContent(share.token, `?k=${accessKey}`);
    assert.equal(content.status, 410);
    assert.equal(content.json().error.code, "expired");
  });

  it("撤回后立刻打不开，凭证也跟着作废；重复撤回不会重复记", async () => {
    const share = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true })).json();
    const accessKey = (await open(share.token)).json().accessKey;

    // 成员可以撤回别人创建的分享
    const revoked = await member.delete(`/api/artifacts/${artifactId}/shares/${share.id}`);
    assert.equal(revoked.status, 200, revoked.text);
    assert.equal(revoked.json().revokedAt, server.clock.now);

    const gone = await open(share.token);
    assert.equal(gone.status, 410);
    assert.equal(gone.json().error.code, "revoked");
    const content = await sharedContent(share.token, `?k=${accessKey}`);
    assert.equal(content.status, 410);
    assert.equal(content.json().error.code, "revoked");

    const again = await member.delete(`/api/artifacts/${artifactId}/shares/${share.id}`);
    assert.equal(again.status, 200);
    assert.equal(again.json().revokedAt, revoked.json().revokedAt);
    const audit = await admin.get("/api/admin/audit?category=share");
    assert.equal(audit.json().items.filter((entry: { action: string }) => entry.action === "unshare").length, 1);
    assert.equal(audit.json().items[0].detail, "撤回了分享链接");

    const unknown = await member.delete(`/api/artifacts/${artifactId}/shares/nope`);
    assert.equal(unknown.status, 404);
  });

  it("同一地址对同一条链接连错 10 次口令后被拦下", async () => {
    const share = (await createShare(admin, { expiresDays: null, passphrase: "letmein", allowDownload: true })).json();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await open(share.token, { passphrase: `wrong-${attempt}` });
      assert.equal(response.status, 401, `第 ${attempt} 次应该是 401`);
    }
    const blocked = await open(share.token, { passphrase: "letmein" });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json().error.code, "rate_limited");
    server.clock.advance(15 * 60_000 + 1000);
    assert.equal((await open(share.token, { passphrase: "letmein" })).status, 200);
  });

  it("只能在线查看的链接不能下载；只能取最新版本里的文件", async () => {
    const viewOnly = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: false })).json();
    const view = await sharedContent(viewOnly.token);
    assert.equal(view.status, 200);
    assert.equal(view.headers.get("content-disposition"), null);
    const download = await sharedContent(viewOnly.token, "?download=1");
    assert.equal(download.status, 403);
    assert.equal(download.json().error.code, "forbidden");

    const downloadable = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true })).json();
    const file = await sharedContent(downloadable.token, "?download=1");
    assert.equal(file.status, 200);
    assert.match(file.headers.get("content-disposition") ?? "", /^attachment; filename="README\.md"/);

    // 旧版本的文件不在分享范围内
    const oldFileId = (await admin.get(`/api/artifacts/${artifactId}`)).json().artifact.versions[0].files[0].id;
    const old = await new TestClient(server.app).get(`/api/shared/${downloadable.token}/files/${oldFileId}/content`);
    assert.equal(old.status, 403);
    assert.equal(old.json().error.code, "forbidden");
  });

  it("一条链接的凭证拿到另一条链接上不认", async () => {
    const first = (await createShare(admin, { expiresDays: null, passphrase: "pw-one", allowDownload: true })).json();
    const second = (await createShare(admin, { expiresDays: null, passphrase: "pw-two", allowDownload: true })).json();
    const keyOfFirst = (await open(first.token, { passphrase: "pw-one" })).json().accessKey;
    const crossed = await sharedContent(second.token, `?k=${keyOfFirst}`);
    assert.equal(crossed.status, 403);
    assert.equal(crossed.json().error.code, "passphrase_required");
  });

  it("不存在的链接 404，工件删掉后链接也没了", async () => {
    const missing = await open("doesnotexist");
    assert.equal(missing.status, 404);
    assert.equal(missing.json().error.code, "not_found");

    const share = (await createShare(admin, { expiresDays: null, passphrase: null, allowDownload: true })).json();
    await admin.delete(`/api/artifacts/${artifactId}`);
    const gone = await open(share.token);
    assert.equal(gone.status, 404);
    assert.equal(gone.json().error.code, "not_found");
  });

  it("仅自己可见的工件依然允许创建者建公开分享链接，非创建者无权建链或撤回", async () => {
    const other = await addMember(server, admin, "wangwu");
    const priv = (await publish(member, { meta: { title: "私密报告", tags: [] }, files: { "a.md": "secret" } })).json();
    assert.equal(priv.visibility, "private");

    // 其他成员不能给私密工件建分享链接
    assert.equal((await createShare(other, { expiresDays: 7, allowDownload: true }, priv.id)).status, 403);

    // 创建者可以建外链，外部访客免登录能正常访问
    const created = await createShare(member, { expiresDays: 7, allowDownload: true }, priv.id);
    assert.equal(created.status, 200, created.text);
    const share = created.json();
    const visited = await open(share.token);
    assert.equal(visited.status, 200, visited.text);
    assert.equal(visited.json().artifact.title, "私密报告");

    // 其他成员不能撤回私密工件的分享链接，管理员和创建者可以
    assert.equal((await other.delete(`/api/artifacts/${priv.id}/shares/${share.id}`)).status, 403);
    assert.equal((await admin.delete(`/api/artifacts/${priv.id}/shares/${share.id}`)).status, 200);
    assert.equal((await open(share.token)).status, 410);
  });
});
