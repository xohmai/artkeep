/* 工件：发布、追加版本、路径清洗、上传限制、列表、详情、评论、删除、取内容。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DAY,
  HOUR,
  TestClient,
  addMember,
  makeKeyClient,
  publish,
  signUpAdmin,
  startServer,
  type TestServer,
} from "./helpers.ts";

const META = { title: "十一月周报", description: "本周进展", tags: ["周报", "demo"], projectName: "周报组" };
const FILES = { "data/a.csv": "x,y\n1,2\n", "README.md": "# 你好\n\n正文第一段\n正文第二段\n", "notes.txt": "备注\n" };

const storedPath = (server: TestServer, artifactId: string, version: number, path: string) =>
  join(server.dataDir, "files", artifactId, String(version), ...path.split("/"));

const tempEntries = (server: TestServer) => readdirSync(join(server.dataDir, "tmp"));

describe("工件", () => {
  let server: TestServer;
  let admin: TestClient;
  let member: TestClient;

  beforeEach(async () => {
    server = startServer();
    admin = await signUpAdmin(server);
    member = await addMember(server, admin, "lisi");
  });

  afterEach(() => {
    server.close();
  });

  /* ---------- 发布 ---------- */

  it("发布新工件：返回结构、磁盘布局、默认主文件和摘要", async () => {
    const response = await publish(admin, { meta: META, files: FILES });
    assert.equal(response.status, 200, response.text);
    const artifact = response.json();
    assert.match(artifact.id, /^[a-z0-9]{6}$/);
    assert.equal(artifact.title, "十一月周报");
    assert.deepEqual(artifact.tags, ["周报", "demo"]);
    assert.ok(artifact.projectId);
    assert.equal(artifact.createdById.length, 10);
    assert.equal(artifact.versions.length, 1);

    const version = artifact.versions[0];
    assert.equal(version.id, `${artifact.id}-v1`);
    assert.equal(version.number, 1);
    // 没填发布说明时的默认说法
    assert.equal(version.message, "首次发布");
    assert.equal(version.source, "web");
    assert.equal(version.authorId, artifact.createdById);
    // 没指定主文件：文档类优先，所以是 README.md 而不是按路径排在最前的 csv
    assert.equal(version.mainPath, "README.md");
    assert.deepEqual(
      version.files.map((file: { path: string; kind: string; contentType: string; size: number }) => [file.path, file.kind, file.contentType, file.size]),
      [
        ["data/a.csv", "csv", "text/csv", 8],
        ["notes.txt", "text", "text/plain", 7],
        ["README.md", "markdown", "text/markdown", 42],
      ],
    );
    // 取内容用的标识就是文件自己的 ID
    assert.equal(version.files[0].contentId, version.files[0].id);

    // 文件落在 <数据目录>/files/<工件 ID>/<版本号>/<相对路径>
    assert.equal(readFileSync(storedPath(server, artifact.id, 1, "data/a.csv"), "utf8"), "x,y\n1,2\n");
    assert.ok(existsSync(storedPath(server, artifact.id, 1, "README.md")));
    // 入库之后暂存目录是空的
    assert.deepEqual(tempEntries(server), []);

    // 列表上的摘要取主文件的非空行
    const list = await admin.get("/api/artifacts");
    assert.equal(list.json().items[0].snippet, "# 你好\n正文第一段\n正文第二段");
    assert.equal(list.json().items[0].mainContentId, version.files[2].id);
  });

  it("显式指定的主文件原样采用", async () => {
    const response = await publish(admin, { meta: { ...META, mainPath: "notes.txt" }, files: FILES });
    assert.equal(response.json().versions[0].mainPath, "notes.txt");
    const missing = await publish(admin, { meta: { ...META, mainPath: "nope.md" }, files: FILES });
    assert.equal(missing.status, 400);
    assert.equal(missing.json().error.code, "bad_main_path");
  });

  it("没登录不能发布；密钥要有发布权限，来源记成 CLI 或 MCP", async () => {
    const anonymous = await publish(new TestClient(server.app), { meta: META, files: FILES });
    assert.equal(anonymous.status, 401);

    const reader = await makeKeyClient(server, admin, "admin", ["read"]);
    const denied = await publish(reader, { meta: META, files: FILES });
    assert.equal(denied.status, 403);
    assert.equal(denied.json().error.code, "missing_scope");

    const writer = await makeKeyClient(server, admin, "admin", ["publish"]);
    const viaCli = await publish(writer, { meta: META, files: FILES });
    assert.equal(viaCli.status, 200);
    assert.equal(viaCli.json().versions[0].source, "cli");

    const viaMcp = await publish(writer, { meta: { ...META, source: "mcp" }, files: FILES });
    assert.equal(viaMcp.json().versions[0].source, "mcp");

    // 网页登录即使自报来源也还是算网页上传
    const viaWeb = await publish(admin, { meta: { ...META, source: "mcp" }, files: FILES });
    assert.equal(viaWeb.json().versions[0].source, "web");

    const audit = await admin.get("/api/admin/audit?category=publish");
    assert.ok(audit.json().items.some((entry: { detail: string }) => entry.detail === "首次发布 v1 · 仅自己可见 · 3 个文件 · MCP"));
    assert.ok(audit.json().items.some((entry: { detail: string }) => entry.detail.endsWith("· CLI")));
    assert.ok(audit.json().items.some((entry: { detail: string }) => entry.detail.endsWith("· 网页上传")));
  });

  /* ---------- 追加版本 ---------- */

  it("重复上传同一文件时摘要稳定，各版本仍按独立的 contentId 取内容", async () => {
    const path = "examples/first.json";
    const body = '{"page":1}';
    const initial = await publish(admin, { meta: META, files: { [path]: body } });
    assert.equal(initial.status, 200, initial.text);
    const first = initial.json();
    const digest = createHash("sha256").update(body).digest("hex");
    assert.equal(first.versions[0].files[0].sha256, digest);

    const next = await publish(admin, { meta: { baseline: 1 }, files: { [path]: body } }, first.id);
    assert.equal(next.status, 200, next.text);
    assert.equal(next.json().versions[1].files[0].sha256, digest);
    const detail = await admin.get(`/api/artifacts/${first.id}`);
    const [v1, v2] = detail.json().artifact.versions;
    assert.notEqual(v1.files[0].contentId, v2.files[0].contentId);
    for (const version of [v1, v2]) {
      const file = version.files[0];
      assert.equal(file.sha256, digest);
      assert.equal(file.contentId, file.id);
      const response = await admin.get(`/api/files/${file.contentId}/content`);
      assert.equal(response.status, 200, response.text);
      assert.equal(response.text, body);
    }
  });

  it("追加版本：带基线时线上版本必须对得上", async () => {
    const first = (await publish(admin, { meta: { ...META, visibility: "team" }, files: { "README.md": "v1\n" } })).json();

    const stale = await publish(member, { meta: { message: "落后了", baseline: 5 }, files: { "README.md": "x\n" } }, first.id);
    assert.equal(stale.status, 409);
    assert.equal(stale.json().error.code, "stale_version");
    assert.match(stale.json().error.message, /v1/);

    // 成员可以给别人的工件追加版本
    const second = await publish(member, { meta: { message: "补充说明", baseline: 1 }, files: { "README.md": "v2\n" } }, first.id);
    assert.equal(second.status, 200, second.text);
    assert.equal(second.json().versions.length, 2);
    assert.equal(second.json().versions[1].number, 2);
    assert.equal(second.json().versions[1].message, "补充说明");
    assert.equal(second.json().versions[1].authorId.length, 10);
    assert.notEqual(second.json().versions[1].authorId, first.createdById);
    // 旧版本还在，新版本落在新目录里
    assert.equal(readFileSync(storedPath(server, first.id, 1, "README.md"), "utf8"), "v1\n");
    assert.equal(readFileSync(storedPath(server, first.id, 2, "README.md"), "utf8"), "v2\n");

    // 不带基线就能接着发
    const third = await publish(admin, { meta: { message: "v3" }, files: { "README.md": "v3\n" } }, first.id);
    assert.equal(third.status, 200);
    assert.equal(third.json().versions.length, 3);

    // 基线比线上还新也不行
    const ahead = await publish(admin, { meta: { baseline: 9 }, files: { "README.md": "x\n" } }, first.id);
    assert.equal(ahead.status, 409);

    const unknown = await publish(admin, { meta: {}, files: { "README.md": "x\n" } }, "zzzzzz");
    assert.equal(unknown.status, 404);
  });

  it("追加版本时不要求标题，默认沿用上一版的主文件", async () => {
    const first = (await publish(admin, { meta: META, files: { "README.md": "v1\n", "data.csv": "a\n" } })).json();
    const second = await publish(admin, { meta: { message: "只换了数据" }, files: { "data.csv": "b\n" } }, first.id);
    assert.equal(second.status, 200, second.text);
    // 这次没带 README.md，于是重新挑：只剩 data.csv
    assert.equal(second.json().versions[1].mainPath, "data.csv");
    // v3 带回了 README.md，但上一版的主文件是 data.csv，沿用上一版
    const third = await publish(admin, { meta: { message: "带回了说明" }, files: { "README.md": "v3\n", "data.csv": "c\n" } }, first.id);
    assert.equal(third.json().versions[2].mainPath, "data.csv");
    // 想换回来就显式指定
    const fourth = await publish(admin, { meta: { message: "v4", mainPath: "README.md" }, files: { "README.md": "v4\n" } }, first.id);
    assert.equal(fourth.json().versions[3].mainPath, "README.md");
  });

  /* ---------- 路径清洗 ---------- */

  it("文件路径里的越界、保留名和非法字符一律拒绝", async () => {
    const cases: [string, string][] = [
      ["../evil.txt", ".."],
      ["a/../../evil.txt", ".."],
      ["..\\evil.txt", ".."],
      ["C:\\windows\\system32\\x.txt", "不能用的字符"],
      ["con.txt", "系统保留的名字"],
      ["aux", "系统保留的名字"],
      ["LPT1.log", "系统保留的名字"],
      ["trailing.", "句点结尾"],
      ["bad<name>.txt", "不能用的字符"],
    ];
    for (const [path, expected] of cases) {
      const response = await publish(admin, { meta: META, files: { [path]: "x\n" } });
      assert.equal(response.status, 400, path);
      assert.equal(response.json().error.code, "bad_path", path);
      assert.ok(response.json().error.message.includes(expected), path);
    }
    // 出错的请求不留东西
    assert.deepEqual(tempEntries(server), []);
    assert.equal((await admin.get("/api/artifacts")).json().total, 0);
  });

  it("反斜杠当分隔符、空段和当前目录段被丢掉，同一个位置不能放两个文件", async () => {
    const ok = await publish(admin, {
      meta: META,
      files: { "dir\\sub\\file.txt": "a\n", "./top.txt": "b\n", "  spaced name.md  ": "c\n" },
    });
    assert.equal(ok.status, 200, ok.text);
    assert.deepEqual(
      ok.json().versions[0].files.map((file: { path: string }) => file.path),
      ["dir/sub/file.txt", "spaced name.md", "top.txt"],
    );

    const duplicate = await publish(admin, { meta: META, files: { "a.md": "1", "./a.md": "2" } });
    assert.equal(duplicate.status, 400);
    // 不分大小写：Windows 和 macOS 的磁盘上这两个会撞
    const caseClash = await publish(admin, { meta: META, files: { "Report.md": "1", "report.md": "2" } });
    assert.equal(caseClash.status, 400);
    assert.equal(caseClash.json().error.code, "bad_path");

    const metaEscape = await publish(admin, { meta: { ...META, mainPath: "../x" }, files: { "a.md": "1" } });
    assert.equal(metaEscape.status, 400);
  });

  /* ---------- 上传限制 ---------- */

  it("超过单文件、单版本、文件数限制的上传被拒，而且不留残余", async () => {
    const settings = await admin.patch("/api/admin/settings", {
      json: { limits: { maxFileSize: 100, maxVersionSize: 150, maxFilesPerVersion: 2 } },
    });
    assert.equal(settings.status, 200);

    const big = await publish(admin, { meta: META, files: { "big.bin": new Uint8Array(101) } });
    assert.equal(big.status, 413);
    assert.equal(big.json().error.code, "file_too_large");
    assert.ok(big.json().error.message.includes("big.bin"));

    const many = await publish(admin, { meta: META, files: { "a": "1", "b": "2", "c": "3" } });
    assert.equal(many.status, 413);
    assert.equal(many.json().error.code, "too_many_files");

    const total = await publish(admin, { meta: META, files: { "a.bin": new Uint8Array(100), "b.bin": new Uint8Array(60) } });
    assert.equal(total.status, 413);
    assert.equal(total.json().error.code, "version_too_large");

    // 刚好到上限是可以的
    const edge = await publish(admin, { meta: META, files: { "a.bin": new Uint8Array(100), "b.bin": new Uint8Array(50) } });
    assert.equal(edge.status, 200, edge.text);

    assert.deepEqual(tempEntries(server), []);
    assert.equal((await admin.get("/api/artifacts")).json().total, 1);
  });

  it("发布信息的检查：没有 meta、不是 JSON、排在文件后面、字段不合规", async () => {
    const plain = await admin.post("/api/artifacts", { json: META });
    assert.equal(plain.status, 400);
    assert.equal(plain.json().error.code, "bad_upload");

    const broken = new FormData();
    broken.append("meta", "{title:");
    broken.append("a.md", new Blob(["x"]), "a.md");
    const brokenResponse = await admin.post("/api/artifacts", { form: broken });
    assert.equal(brokenResponse.status, 400);
    assert.equal(brokenResponse.json().error.code, "bad_meta");

    const afterFiles = new FormData();
    afterFiles.append("a.md", new Blob(["x"]), "a.md");
    afterFiles.append("meta", JSON.stringify({ title: "晚了" }));
    const late = await admin.post("/api/artifacts", { form: afterFiles });
    assert.equal(late.status, 400);
    assert.equal(late.json().error.code, "bad_upload");

    const empty = new FormData();
    empty.append("meta", JSON.stringify({ title: "没有文件" }));
    const noFiles = await admin.post("/api/artifacts", { form: empty });
    assert.equal(noFiles.status, 400);
    assert.equal(noFiles.json().error.code, "empty");

    const cases: [string, Record<string, unknown>, string][] = [
      ["没有标题", {}, "bad_title"],
      ["标题太长", { title: "标".repeat(121) }, "bad_title"],
      ["标题是空白", { title: "   " }, "bad_title"],
      ["描述太长", { title: "甲", description: "描".repeat(501) }, "bad_description"],
      ["标签太多", { title: "甲", tags: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }, "bad_tags"],
      ["标签不是数组", { title: "甲", tags: "a" }, "bad_request"],
      ["项目名太长", { title: "甲", projectName: "项".repeat(61) }, "bad_project"],
    ];
    for (const [label, meta, code] of cases) {
      const response = await publish(admin, { meta, files: { "a.md": "x" } });
      assert.equal(response.status, 400, label);
      assert.equal(response.json().error.code, code, label);
    }
    assert.deepEqual(tempEntries(server), []);
  });

  it("标签去掉开头的井号、截到 20 个字、不分大小写去重", async () => {
    const response = await publish(admin, {
      meta: { title: "标签", tags: ["#周报", "周报", "  ", "很".repeat(30)] },
      files: { "a.md": "x" },
    });
    assert.deepEqual(response.json().tags, ["周报", "很".repeat(20)]);
    assert.equal(response.json().description, "");
    assert.equal(response.json().projectId, null);
  });

  /* ---------- 列表与搜索 ---------- */

  it("列表：搜索、时间范围、筛选、排序、分页和筛选项", async () => {
    // 每个工件相差一小时
    const a = (await publish(admin, { meta: { title: "十一月周报", tags: ["周报"], projectName: "周报", visibility: "team" }, files: { "r.md": "x" } })).json();
    server.clock.advance(HOUR);
    const b = (await publish(member, { meta: { title: "部署手册", tags: ["运维"], description: "内网部署步骤", visibility: "team" }, files: { "r.md": "x" } })).json();
    server.clock.advance(HOUR);
    const c = (await publish(admin, { meta: { title: "竞品分析", tags: ["周报", "竞品"], projectName: "调研", visibility: "team" }, files: { "data.csv": "x" } })).json();
    server.clock.advance(HOUR);
    const d = (await publish(member, { meta: { title: "API 文档", projectName: "调研", visibility: "team" }, files: { "index.md": "x", "openapi.json": "{}" } })).json();
    server.clock.advance(3 * DAY);
    const e = (await publish(admin, { meta: { title: "最新纪要", projectName: "周报", visibility: "team" }, files: { "r.md": "x" } })).json();

    const list = async (query: string) => (await admin.get(`/api/artifacts${query}`)).json();
    const titles = (result: Record<string, any>) => (result.items as { title: string }[]).map((item) => item.title);

    // 默认按更新时间倒序
    assert.deepEqual(titles(await list("")), [e.title, d.title, c.title, b.title, a.title]);

    // 关键词：标题、描述、标签、ID，多个词都要出现。「周报」既是甲的标题，也是丙的标签
    assert.deepEqual(titles(await list("?q=%E5%91%A8%E6%8A%A5")), [c.title, a.title]);
    assert.deepEqual(titles(await list("?q=api")), [d.title]);
    assert.deepEqual(titles(await list("?q=%E9%83%A8%E7%BD%B2")), [b.title]);
    assert.deepEqual(titles(await list("?q=%E9%83%A8%E7%BD%B2%20%E5%86%85%E7%BD%91")), [b.title]);
    assert.deepEqual(titles(await list("?q=%E9%83%A8%E7%BD%B2%20%E7%AB%9E%E5%93%81")), []);
    assert.deepEqual(titles(await list(`?q=${a.id}`)), [a.title]);
    assert.equal((await list("?q=")).total, 5);
    // 通配符不当通配符用
    assert.equal((await list("?q=%25")).total, 0);

    // 时间范围
    assert.deepEqual(titles(await list("?range=day")), [e.title]);
    assert.equal((await list("?range=week")).total, 5);
    assert.equal((await list("?range=month")).total, 5);

    // 筛选
    assert.deepEqual(titles(await list("?kinds=csv")), [c.title]);
    assert.deepEqual(titles(await list("?projectId=none")), [b.title]);
    assert.deepEqual(titles(await list(`?creatorId=${b.createdById}`)), [d.title, b.title]);
    assert.deepEqual(titles(await list(`?projectId=${c.projectId}`)), [d.title, c.title]);
    assert.deepEqual(titles(await list(`?projectId=${c.projectId}&kinds=markdown`)), [d.title]);

    // 按标题排序：中文按拼音（部、竞、十、最），不是按码位；英文标题排在中文后面
    assert.deepEqual(titles(await list("?sort=title")), [b.title, c.title, a.title, e.title, d.title]);
    assert.deepEqual(titles(await list("?sort=created")), [e.title, d.title, c.title, b.title, a.title]);

    // 分页：默认倒序，第 5 条是最早发布的那个
    const page = await list("?limit=2&offset=4");
    assert.equal(page.total, 5);
    assert.deepEqual(titles(page), [a.title]);

    // 筛选项：先按关键词和时间圈定范围，再统计；项目、创建者、类型三个维度的筛选互不影响
    const all = await list("");
    assert.deepEqual(
      all.facets.projects.map((item: { name: string; count: number }) => [item.name, item.count]),
      [["周报", 2], ["调研", 2], ["未归入项目", 1]],
    );
    assert.deepEqual(
      all.facets.creators.map((item: { count: number }) => item.count),
      [3, 2],
    );
    assert.deepEqual(
      all.facets.kinds.map((item: { kind: string; count: number }) => [item.kind, item.count]),
      [["markdown", 4], ["csv", 1]],
    );
    const narrowed = await list("?kinds=csv");
    assert.equal(narrowed.facets.kinds[0].count, 4);

    // 汇总字段
    const summary = all.items.find((item: { id: string }) => item.id === d.id);
    assert.equal(summary.projectName, "调研");
    assert.equal(summary.creatorName, "成员lisi");
    assert.equal(summary.fileCount, 2);
    assert.equal(summary.latestVersion, 1);
  });

  it("库概况：限制、统计、成员、项目和标签", async () => {
    await publish(admin, { meta: { title: "甲", tags: ["周报"] }, files: { "a.md": "x" } });
    await publish(admin, { meta: { title: "乙", tags: ["周报", "运维"] }, files: { "b.md": "x" } });
    const response = await admin.get("/api/meta");
    assert.equal(response.status, 200);
    const meta = response.json();
    assert.equal(meta.limits.maxFileSize, 100 * 1024 * 1024);
    assert.deepEqual(meta.stats, { artifacts: 2, versions: 2, projects: 0, bytes: 2 });
    assert.deepEqual(meta.users.map((user: { handle: string }) => user.handle), ["admin", "lisi"]);
    assert.deepEqual(meta.tags, [
      { name: "周报", count: 2 },
      { name: "运维", count: 1 },
    ]);

    // 没登录不能看
    assert.equal((await new TestClient(server.app).get("/api/meta")).status, 401);
    const reader = await makeKeyClient(server, admin, "lisi", ["read"]);
    assert.equal((await reader.get("/api/meta")).status, 200);
  });

  /* ---------- 详情与评论 ---------- */

  it("详情带上作者、项目、评论和分享；评论按版本挂在工件上", async () => {
    const artifact = (await publish(admin, { meta: { ...META, visibility: "team" }, files: FILES })).json();
    const byMember = await member.post(`/api/artifacts/${artifact.id}/comments`, { json: { versionNumber: 1, body: " 排版不错 " } });
    assert.equal(byMember.status, 200, byMember.text);
    assert.equal(byMember.json().body, "排版不错");
    assert.equal(byMember.json().byAgent, false);
    const byAdmin = await admin.post(`/api/artifacts/${artifact.id}/comments`, { json: { versionNumber: 1, body: "谢谢" } });

    const writer = await makeKeyClient(server, admin, "lisi", ["publish", "read", "comment"]);
    const byAgent = await writer.post(`/api/artifacts/${artifact.id}/comments`, { json: { versionNumber: 1, body: "agent 的留言" } });
    assert.equal(byAgent.json().byAgent, true);
    assert.equal(byAgent.json().authorId, byMember.json().authorId);

    const detail = await admin.get(`/api/artifacts/${artifact.id.toUpperCase()}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.json().projectName, "周报组");
    // 详情里的评论新的在前
    assert.deepEqual(
      detail.json().comments.map((comment: { id: string }) => comment.id),
      [byAgent.json().id, byAdmin.json().id, byMember.json().id],
    );
    // 作者里出现了两位成员（管理员、李四），agent 的评论记在密钥所有者名下
    assert.equal(Object.keys(detail.json().authors).length, 2);
    assert.equal(detail.json().shares.length, 0);

    // 给 agent 用的评论接口旧的在前
    const forAgent = await writer.get(`/api/artifacts/${artifact.id}/comments`);
    assert.deepEqual(
      forAgent.json().map((comment: { id: string }) => comment.id),
      [byMember.json().id, byAdmin.json().id, byAgent.json().id],
    );

    const missing = await admin.get("/api/artifacts/zzzzzz");
    assert.equal(missing.status, 404);
  });

  it("评论的校验和删除权限", async () => {
    const artifact = (await publish(admin, { meta: { ...META, visibility: "team" }, files: FILES })).json();
    const path = `/api/artifacts/${artifact.id}/comments`;
    const cases: [Record<string, unknown>, string][] = [
      [{ versionNumber: 1, body: "   " }, "empty"],
      [{ versionNumber: 1, body: "" }, "empty"],
      [{ versionNumber: 9, body: "针对不存在的版本" }, "bad_version"],
      [{ versionNumber: "1", body: "版本号不是数字" }, "bad_request"],
      [{ body: "缺版本号" }, "bad_request"],
    ];
    for (const [body, code] of cases) {
      const response = await admin.post(path, { json: body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(response.json().error.code, code);
    }

    const mine = await member.post(path, { json: { versionNumber: 1, body: "李四的评论" } });
    const theirs = await admin.post(path, { json: { versionNumber: 1, body: "管理员的评论" } });

    // 成员删不了别人的评论，管理员可以
    const forbidden = await member.delete(`${path}/${theirs.json().id}`);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json().error.code, "forbidden");
    assert.equal((await admin.delete(`${path}/${mine.json().id}`)).status, 200);
    assert.equal((await admin.get(`/api/artifacts/${artifact.id}`)).json().comments.length, 1);
    // 删掉之后再删是 404
    assert.equal((await member.delete(`${path}/${mine.json().id}`)).status, 404);

    // 写评论需要密钥有评论权限
    const publisher = await makeKeyClient(server, admin, "lisi", ["publish"]);
    const noScope = await publisher.post(path, { json: { versionNumber: 1, body: "hi" } });
    assert.equal(noScope.status, 403);
    assert.equal(noScope.json().error.code, "missing_scope");
  });

  /* ---------- 删除 ---------- */

  it("只有创建者和管理员能删除；删除后文件、分享、空项目一并清掉", async () => {
    const mine = (await publish(member, { meta: { title: "李四的", projectName: "独一份" }, files: { "a.md": "1" } })).json();
    await publish(member, { meta: { message: "v2" }, files: { "a.md": "2", "b.md": "3" } }, mine.id);
    const theirs = (await publish(admin, { meta: { title: "管理员的" }, files: { "a.md": "1" } })).json();
    const share = await member.post(`/api/artifacts/${mine.id}/shares`, { json: { expiresDays: null, passphrase: null, allowDownload: true } });
    assert.equal(share.status, 200);

    const forbidden = await member.delete(`/api/artifacts/${theirs.id}`);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json().error.code, "forbidden");

    const removed = await admin.delete(`/api/artifacts/${mine.id}`);
    assert.equal(removed.status, 200);
    assert.equal((await admin.get(`/api/artifacts/${mine.id}`)).status, 404);
    assert.equal(existsSync(join(server.dataDir, "files", mine.id)), false);
    // 分享链接跟着失效
    const link = await new TestClient(server.app).post(`/api/shared/${share.json().token}/access`, { json: {} });
    assert.equal(link.status, 404);
    // 只属于它的项目也不再保留
    assert.equal((await admin.get("/api/meta")).json().projects.length, 0);
    assert.equal((await admin.get("/api/artifacts")).json().total, 1);

    const audit = await admin.get("/api/admin/audit?category=delete");
    assert.equal(audit.json().total, 1);
    assert.equal(audit.json().items[0].title, "李四的");
    assert.equal(audit.json().items[0].detail, "删除了工件（2 个版本、2 个文件）");

    // 已经删掉的再删是 404
    assert.equal((await admin.delete(`/api/artifacts/${mine.id}`)).status, 404);
  });

  /* ---------- 取内容 ---------- */

  it("取文件内容：类型、缓存、断点续传、下载、危险类型的处理", async () => {
    const artifact = (
      await publish(admin, {
        meta: META,
        files: {
          "README.md": "hello markdown",
          "报告.docx": "x".repeat(10),
          "page.html": "<script>alert(1)</script>",
          "logo.svg": "<svg onload='alert(1)'></svg>",
          "data.json": "{}",
        },
      })
    ).json();
    const byPath = Object.fromEntries(artifact.versions[0].files.map((file: { path: string; id: string }) => [file.path, file.id]));
    const content = (id: string, query = "", headers: Record<string, string> = {}) =>
      admin.get(`/api/files/${id}/content${query}`, { headers });

    const text = await content(byPath["README.md"]);
    assert.equal(text.status, 200);
    assert.equal(text.text, "hello markdown");
    assert.equal(text.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.equal(text.headers.get("cache-control"), "private, max-age=31536000, immutable");
    assert.equal(text.headers.get("x-content-type-options"), "nosniff");
    assert.equal(text.headers.get("accept-ranges"), "bytes");
    assert.equal(text.headers.get("content-disposition"), null);
    assert.equal(text.headers.get("content-length"), "14");
    const etag = text.headers.get("etag") ?? "";
    assert.match(etag, /^"[0-9a-f]{64}"$/);
    const cached = await content(byPath["README.md"], "", { "if-none-match": etag });
    assert.equal(cached.status, 304);

    // 断点续传
    const range = await content(byPath["README.md"], "", { range: "bytes=0-4" });
    assert.equal(range.status, 206);
    assert.equal(range.text, "hello");
    assert.equal(range.headers.get("content-range"), "bytes 0-4/14");
    const suffix = await content(byPath["README.md"], "", { range: "bytes=-8" });
    assert.equal(suffix.status, 206);
    assert.equal(suffix.text, "markdown");
    const clipped = await content(byPath["README.md"], "", { range: "bytes=10-999" });
    assert.equal(clipped.status, 206);
    assert.equal(clipped.headers.get("content-range"), "bytes 10-13/14");
    const unsatisfiable = await content(byPath["README.md"], "", { range: "bytes=99-" });
    assert.equal(unsatisfiable.status, 416);
    assert.equal(unsatisfiable.headers.get("content-range"), "bytes */14");
    const multi = await content(byPath["README.md"], "", { range: "bytes=0-1,4-5" });
    assert.equal(multi.status, 200);

    // 下载：文件名有中文时用 filename*
    const download = await content(byPath["报告.docx"], "?download=1");
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-disposition"), "attachment; filename=\"__.docx\"; filename*=UTF-8''%E6%8A%A5%E5%91%8A.docx");
    assert.equal(download.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    // 网页和 SVG 里能带脚本：直接打开地址只让下载，并且关进沙箱
    for (const path of ["page.html", "logo.svg"]) {
      const active = await content(byPath[path]);
      assert.equal(active.status, 200);
      assert.match(active.headers.get("content-disposition") ?? "", /^attachment;/);
      assert.equal(active.headers.get("content-security-policy"), "sandbox; default-src 'none'");
    }
    const json = await content(byPath["data.json"]);
    assert.equal(json.headers.get("content-disposition"), null);
    assert.equal(json.headers.get("content-type"), "application/json");
  });

  it("取内容要登录，密钥要有读取权限", async () => {
    const artifact = (await publish(admin, { meta: { ...META, visibility: "team" }, files: { "a.md": "x" } })).json();
    const fileId = artifact.versions[0].files[0].id;
    assert.equal((await new TestClient(server.app).get(`/api/files/${fileId}/content`)).status, 401);

    const publisher = await makeKeyClient(server, admin, "admin", ["publish"]);
    assert.equal((await publisher.get(`/api/files/${fileId}/content`)).status, 403);
    const reader = await makeKeyClient(server, admin, "lisi", ["read"]);
    assert.equal((await reader.get(`/api/files/${fileId}/content`)).text, "x");

    assert.equal((await admin.get("/api/files/f-nope/content")).status, 404);
  });

  /* ---------- 可见范围与权限隔离 ---------- */

  it("私密工件默认仅创建者和管理员可见，不泄露到其他成员的列表、库概况、预览和文件内容", async () => {
    const other = await addMember(server, admin, "wangwu");
    const priv = (
      await publish(member, {
        meta: { title: "个人草稿", projectName: "私密项目", tags: ["草稿"] },
        files: { "index.html": "<h1>secret</h1>", "notes.md": "confidential" },
      })
    ).json();
    assert.equal(priv.visibility, "private");
    const fileId = priv.versions[0].files[0].id;

    // 创建者本人能正常看到、读取和列出
    assert.equal((await member.get("/api/artifacts")).json().total, 1);
    assert.equal((await member.get(`/api/artifacts/${priv.id}`)).status, 200);
    assert.equal((await member.get(`/api/files/${fileId}/content`)).status, 200);
    assert.equal((await member.get(`/api/artifacts/${priv.id}/versions/1/preview-token`)).status, 200);

    // 其他普通成员完全隔离：列表和库概况里不出现，项目名和标签也不泄露
    const otherList = (await other.get("/api/artifacts")).json();
    assert.equal(otherList.total, 0);
    assert.equal(otherList.facets.projects.length, 0);
    // 非管理员带 includeAll=1 也不起作用
    assert.equal((await other.get("/api/artifacts?includeAll=1")).json().total, 0);
    const otherMeta = (await other.get("/api/meta")).json();
    assert.deepEqual(otherMeta.stats, { artifacts: 0, versions: 0, projects: 0, bytes: 0 });
    assert.deepEqual(otherMeta.projects, []);
    assert.deepEqual(otherMeta.tags, []);

    // 其他成员直接访问详情、文件内容、预览凭证、评论、追加版本、分享、修改可见范围均被 403 拒绝
    assert.equal((await other.get(`/api/artifacts/${priv.id}`)).status, 403);
    assert.equal((await other.get(`/api/files/${fileId}/content`)).status, 403);
    assert.equal((await other.get(`/api/artifacts/${priv.id}/versions/1/preview-token`)).status, 403);
    assert.equal((await other.get(`/api/artifacts/${priv.id}/comments`)).status, 403);
    assert.equal((await other.post(`/api/artifacts/${priv.id}/comments`, { json: { versionNumber: 1, body: "hi" } })).status, 403);
    assert.equal((await publish(other, { meta: { message: "v2" }, files: { "notes.md": "hack" } }, priv.id)).status, 403);
    assert.equal((await other.post(`/api/artifacts/${priv.id}/shares`, { json: { expiresDays: 7, allowDownload: true } })).status, 403);
    assert.equal((await other.patch(`/api/artifacts/${priv.id}`, { json: { visibility: "team" } })).status, 403);

    // 管理员默认列表不混入他人的私密工件，带上 includeAll=1 时可见全部；直接访问详情/文件/管理则始终允许
    assert.equal((await admin.get("/api/artifacts")).json().total, 0);
    assert.equal((await admin.get("/api/meta")).json().stats.artifacts, 0);
    assert.equal((await admin.get("/api/artifacts?includeAll=1")).json().total, 1);
    assert.equal((await admin.get("/api/meta?includeAll=1")).json().stats.artifacts, 1);
    assert.equal((await admin.get(`/api/artifacts/${priv.id}`)).status, 200);
    assert.equal((await admin.get(`/api/files/${fileId}/content`)).status, 200);
    assert.equal((await admin.get(`/api/artifacts/${priv.id}/versions/1/preview-token`)).status, 200);

    // 创建者在团队中开放后，其他成员立刻可见、可协作，但仍不能修改可见范围或删除
    const opened = await member.patch(`/api/artifacts/${priv.id}`, { json: { visibility: "team" } });
    assert.equal(opened.status, 200, opened.text);
    assert.equal(opened.json().visibility, "team");

    assert.equal((await other.get("/api/artifacts")).json().total, 1);
    assert.equal((await other.get("/api/artifacts?visibility=team")).json().total, 1);
    assert.equal((await other.get("/api/artifacts?visibility=private")).json().total, 0);
    assert.equal((await other.get("/api/meta")).json().projects[0].name, "私密项目");
    assert.equal((await other.get(`/api/artifacts/${priv.id}`)).status, 200);
    assert.equal((await other.get(`/api/files/${fileId}/content`)).status, 200);
    assert.equal((await other.post(`/api/artifacts/${priv.id}/comments`, { json: { versionNumber: 1, body: "看到了" } })).status, 200);
    assert.equal((await other.patch(`/api/artifacts/${priv.id}`, { json: { visibility: "private" } })).status, 403);
    assert.equal((await other.delete(`/api/artifacts/${priv.id}`)).status, 403);

    // 管理员也可以把团队工件改回仅自己可见，并记入操作记录
    const closed = await admin.patch(`/api/artifacts/${priv.id}`, { json: { visibility: "private" } });
    assert.equal(closed.status, 200);
    assert.equal(closed.json().visibility, "private");
    assert.equal((await other.get(`/api/artifacts/${priv.id}`)).status, 403);

    const audit = (await admin.get("/api/admin/audit?category=share")).json();
    assert.deepEqual(
      audit.items.map((entry: { action: string; detail: string }) => [entry.action, entry.detail]),
      [
        ["visibility", "改为仅自己可见"],
        ["visibility", "在团队中开放了工件"],
      ],
    );

    // 非法的可见范围值被 400 拒绝
    assert.equal((await member.patch(`/api/artifacts/${priv.id}`, { json: { visibility: "public" } })).status, 400);
    assert.equal((await publish(member, { meta: { title: "坏值", visibility: "public" }, files: { "a.md": "x" } })).status, 400);
  });

  /* ---------- 编辑元信息 ---------- */

  it("编辑工件元信息：标题、描述、标签、项目与可见范围，及空项目清理与审计记录", async () => {
    const other = await addMember(server, admin, "wangwu");
    const created = (
      await publish(member, {
        meta: { title: "初稿", description: "旧描述", tags: ["草稿", "周报"], projectName: "旧项目", visibility: "private" },
        files: { "README.md": "hello\n" },
      })
    ).json();
    const initialUpdatedAt = created.updatedAt;

    // 仅改可见范围不刷新 updatedAt
    server.clock.advance(HOUR);
    const visOnly = await member.patch(`/api/artifacts/${created.id}`, { json: { visibility: "team" } });
    assert.equal(visOnly.status, 200, visOnly.text);
    assert.equal(visOnly.json().visibility, "team");
    assert.equal(visOnly.json().updatedAt, initialUpdatedAt);

    // 其他成员即使对 team 工件也不能编辑元信息
    assert.equal((await other.patch(`/api/artifacts/${created.id}`, { json: { title: "篡改" } })).status, 403);
    // 只有 read 权限的密钥不能编辑
    const reader = await makeKeyClient(server, admin, "admin", ["read"]);
    assert.equal((await reader.patch(`/api/artifacts/${created.id}`, { json: { title: "篡改" } })).status, 403);

    // 非法输入均返回 400
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: {} })).json().error.code, "empty_patch");
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { title: "   " } })).json().error.code, "bad_title");
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { title: "长".repeat(121) } })).json().error.code, "bad_title");
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { description: "长".repeat(501) } })).json().error.code, "bad_description");
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { tags: "not-array" } })).status, 400);
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { tags: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] } })).json().error.code, "bad_tags");
    assert.equal((await member.patch(`/api/artifacts/${created.id}`, { json: { projectName: "项".repeat(61) } })).json().error.code, "bad_project");

    // 切换项目、去重去 # 标签、更新标题与描述
    server.clock.advance(HOUR);
    const updated = await member.patch(`/api/artifacts/${created.id}`, {
      json: { title: " 正式稿 ", description: " 新描述 ", tags: ["#已定稿", "已定稿", "  ", "交付"], projectName: "新项目" },
    });
    assert.equal(updated.status, 200, updated.text);
    const art = updated.json();
    assert.equal(art.title, "正式稿");
    assert.equal(art.description, "新描述");
    assert.deepEqual(art.tags, ["已定稿", "交付"]);
    assert.ok(art.updatedAt > initialUpdatedAt);
    assert.equal(art.versions.length, 1);

    // 旧项目已空，被自动清理
    const metaAfterSwitch = (await member.get("/api/meta")).json();
    assert.deepEqual(metaAfterSwitch.projects.map((p: { name: string }) => p.name), ["新项目"]);

    // no-op 不新增审计记录
    const auditBeforeNoop = (await admin.get("/api/admin/audit?category=publish")).json().total;
    const noop = await member.patch(`/api/artifacts/${created.id}`, {
      json: { title: "正式稿", description: "新描述", tags: ["已定稿", "交付"], projectName: "新项目", visibility: "team" },
    });
    assert.equal(noop.status, 200);
    assert.equal((await admin.get("/api/admin/audit?category=publish")).json().total, auditBeforeNoop);

    // 管理员可以移出项目（传 null）、清空描述和标签，并同时改回私密
    const cleared = await admin.patch(`/api/artifacts/${created.id}`, {
      json: { description: "", tags: [], projectName: null, visibility: "private" },
    });
    assert.equal(cleared.status, 200, cleared.text);
    assert.equal(cleared.json().description, "");
    assert.deepEqual(cleared.json().tags, []);
    assert.equal(cleared.json().projectId, null);
    assert.equal(cleared.json().visibility, "private");
    assert.deepEqual((await admin.get("/api/meta?includeAll=1")).json().projects, []);

    const publishAudit = (await admin.get("/api/admin/audit?category=publish")).json();
    const updateEntries = publishAudit.items.filter((entry: { action: string }) => entry.action === "update");
    assert.deepEqual(
      updateEntries.map((entry: { title: string; detail: string }) => [entry.title, entry.detail]),
      [
        ["正式稿", "修改了描述、标签、项目（移出项目）"],
        ["正式稿", "修改了标题（原「初稿」）、描述、标签、项目（新项目）"],
      ],
    );
    const shareAudit = (await admin.get("/api/admin/audit?category=share")).json();
    assert.equal(shareAudit.total, 2);
  });
});
