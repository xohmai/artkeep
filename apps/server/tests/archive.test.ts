/* 整版 ZIP 打包下载：成员接口、分享接口、HEAD 预检、权限校验、压缩策略与异常兜底。 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PASSPHRASE_HEADER } from "@artkeep/contract";
import { archiveBaseName } from "../src/http/archive.ts";
import { ORIGIN, TestClient, addMember, makeKeyClient, publish, signUpAdmin, startServer, type TestServer } from "./helpers.ts";

interface ZipEntry {
  name: string;
  method: number;
  data: Buffer;
}

/** 解析 ZIP 中央目录并取出每个条目的路径、压缩方式和还原后的内容 */
function parseZip(buf: Buffer): ZipEntry[] {
  // 从末尾往前找 EOCD 签名 0x06054b50
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, "找不到 ZIP EOCD 记录");
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  const entries: ZipEntry[] = [];
  let offset = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    assert.equal(buf.readUInt32LE(offset), 0x02014b50, "中央目录条目签名不对");
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");

    assert.equal(buf.readUInt32LE(localHeaderOffset), 0x04034b50, "本地文件头签名不对");
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : assert.fail(`不支持的压缩方式：${method}`);

    entries.push({ name, method, data });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** 原始二进制请求，保留完整的响应字节（TestClient.request 会按 UTF-8 转字符串） */
async function fetchRaw(
  server: TestServer,
  method: "GET" | "HEAD",
  path: string,
  client?: TestClient,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; headers: Headers; body: Buffer }> {
  const headers = new Headers(extraHeaders);
  if (client?.cookie) headers.set("cookie", `artkeep_session=${client.cookie}`);
  if (client?.bearer) headers.set("authorization", `Bearer ${client.bearer}`);
  const response = await server.app.request(ORIGIN + path, { method, headers });
  const body = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, body };
}

describe("压缩包基础名称清洗", () => {
  it("保留中文并回退纯非 ASCII 的 ASCII 文件名到工件 ID", () => {
    const result = archiveBaseName({ id: "k3f9x2", title: "季度总结" }, 2);
    assert.equal(result.utf8, "季度总结-v2");
    assert.equal(result.ascii, "k3f9x2-v2");
  });

  it("剔除路径分隔符和危险字符，并限制长度", () => {
    const dirty = archiveBaseName({ id: "a1b2c3", title: '  ../Q4: 报告 / "最终" *?  ' }, 1);
    assert.equal(dirty.utf8, "Q4 报告 最终-v1");
    assert.ok(!dirty.utf8.includes("/"));
    assert.ok(!dirty.utf8.includes(".."));

    const empty = archiveBaseName({ id: "a1b2c3", title: "///...:::" }, 3);
    assert.equal(empty.utf8, "a1b2c3-v3");
    assert.equal(empty.ascii, "a1b2c3-v3");
  });
});

describe("整版 ZIP 打包下载", () => {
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

  it("成员打包下载指定版本：保留目录结构、区分压缩策略并支持 HEAD 预检", async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const v1 = await publish(admin, {
      meta: { title: "项目列表 API", visibility: "team" },
      files: {
        "api.md": "# 项目列表 API\n",
        "examples/first.json": '{"items":[]}\n',
        "assets/logo.png": pngBytes,
        "notes/空文件.txt": "",
      },
    });
    assert.equal(v1.status, 200, v1.text);
    const id = v1.json().id as string;

    const v2 = await publish(
      member,
      {
        meta: { message: "v2 更新" },
        files: {
          "api.md": "# 项目列表 API v2\n",
          "examples/last.json": '{"next_cursor":null}\n',
        },
      },
      id,
    );
    assert.equal(v2.status, 200, v2.text);

    // HEAD 预检：200 且空响应体
    const head = await fetchRaw(server, "HEAD", `/api/artifacts/${id}/versions/1/archive`, member);
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.equal(head.headers.get("content-type"), "application/zip");
    assert.equal(head.headers.get("cache-control"), "private, no-store");
    assert.match(head.headers.get("content-disposition") ?? "", /attachment; filename="API-v1\.zip"; filename\*=UTF-8''/);

    // GET v1
    const res1 = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`, member);
    assert.equal(res1.status, 200);
    const entries1 = parseZip(res1.body);
    assert.deepEqual(
      entries1.map((entry) => entry.name),
      [
        "项目列表 API-v1/api.md",
        "项目列表 API-v1/assets/logo.png",
        "项目列表 API-v1/examples/first.json",
        "项目列表 API-v1/notes/空文件.txt",
      ],
    );
    const byName1 = new Map(entries1.map((entry) => [entry.name, entry]));
    assert.equal(byName1.get("项目列表 API-v1/api.md")?.method, 8); // DEFLATE
    assert.equal(byName1.get("项目列表 API-v1/api.md")?.data.toString("utf8"), "# 项目列表 API\n");
    assert.equal(byName1.get("项目列表 API-v1/assets/logo.png")?.method, 0); // STORE
    assert.deepEqual(byName1.get("项目列表 API-v1/assets/logo.png")?.data, pngBytes);
    assert.equal(byName1.get("项目列表 API-v1/examples/first.json")?.data.toString("utf8"), '{"items":[]}\n');
    assert.equal(byName1.get("项目列表 API-v1/notes/空文件.txt")?.data.length, 0);

    // GET v2：只包含 v2 快照文件
    const res2 = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/2/archive`, admin);
    assert.equal(res2.status, 200);
    const entries2 = parseZip(res2.body);
    assert.deepEqual(
      entries2.map((entry) => entry.name),
      ["项目列表 API-v2/api.md", "项目列表 API-v2/examples/last.json"],
    );
  });

  it("权限、参数校验与磁盘缺文件兜底", async () => {
    const created = await publish(admin, {
      meta: { title: "私密方案", visibility: "private" },
      files: { "a.md": "secret", "b.md": "more" },
    });
    const id = created.json().id as string;

    // 未登录 401
    const anon = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`);
    assert.equal(anon.status, 401);

    // 其他成员看私密工件 403
    const forbidden = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`, member);
    assert.equal(forbidden.status, 403);

    // 缺少 read 权限的 API 密钥 403
    const commentOnly = await makeKeyClient(server, admin, "admin", ["comment"]);
    const noScope = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`, commentOnly);
    assert.equal(noScope.status, 403);

    // 拥有 read 权限的 API 密钥可正常下载
    const reader = await makeKeyClient(server, admin, "admin", ["read"]);
    const withKey = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`, reader);
    assert.equal(withKey.status, 200);
    assert.equal(parseZip(withKey.body).length, 2);

    // 非法或不存在的版本号
    const badVersion = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/0/archive`, admin);
    assert.equal(badVersion.status, 400);
    const missingVersion = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/9/archive`, admin);
    assert.equal(missingVersion.status, 404);

    // 磁盘缺文件时返回 404，不输出损坏压缩包
    rmSync(join(server.dataDir, "files", id, "1", "b.md"));
    const missingHead = await fetchRaw(server, "HEAD", `/api/artifacts/${id}/versions/1/archive`, admin);
    assert.equal(missingHead.status, 404);
    const missingGet = await fetchRaw(server, "GET", `/api/artifacts/${id}/versions/1/archive`, admin);
    assert.equal(missingGet.status, 404);
    assert.equal(JSON.parse(missingGet.body.toString("utf8")).error.code, "not_found");
  });

  it("公开分享链接打包下载：校验允许下载、口令、凭证与撤回状态", async () => {
    const v1 = await publish(admin, {
      meta: { title: "对外报告", visibility: "private" },
      files: { "old.md": "v1" },
    });
    const id = v1.json().id as string;
    await publish(
      admin,
      {
        meta: { message: "v2" },
        files: { "report.md": "# 最终版\n", "data/summary.csv": "a,b\n1,2\n" },
      },
      id,
    );

    // 1. 禁止下载的外链拒绝打包下载
    const viewOnly = (await admin.post(`/api/artifacts/${id}/shares`, { json: { expiresDays: null, passphrase: null, allowDownload: false } })).json();
    const deniedHead = await fetchRaw(server, "HEAD", `/api/shared/${viewOnly.token}/archive`);
    assert.equal(deniedHead.status, 403);
    const deniedGet = await fetchRaw(server, "GET", `/api/shared/${viewOnly.token}/archive`);
    assert.equal(deniedGet.status, 403);

    // 2. 带口令且允许下载的外链
    const share = (await admin.post(`/api/artifacts/${id}/shares`, { json: { expiresDays: null, passphrase: "open-sesame", allowDownload: true } })).json();
    const noPass = await fetchRaw(server, "GET", `/api/shared/${share.token}/archive`);
    assert.equal(noPass.status, 403);

    // 打开分享拿到取内容凭证 k
    const accessed = await new TestClient(server.app).post(`/api/shared/${share.token}/access`, { json: { passphrase: "open-sesame" } });
    assert.equal(accessed.status, 200);
    const accessKey = accessed.json().accessKey as string;

    const headOk = await fetchRaw(server, "HEAD", `/api/shared/${share.token}/archive?k=${encodeURIComponent(accessKey)}`);
    assert.equal(headOk.status, 200);

    const byKey = await fetchRaw(server, "GET", `/api/shared/${share.token}/archive?k=${encodeURIComponent(accessKey)}`);
    assert.equal(byKey.status, 200);
    const entries = parseZip(byKey.body);
    assert.deepEqual(
      entries.map((entry) => entry.name),
      ["对外报告-v2/data/summary.csv", "对外报告-v2/report.md"],
    );

    // 也支持用口令请求头直接取
    const byHeader = await fetchRaw(server, "GET", `/api/shared/${share.token}/archive`, undefined, {
      [PASSPHRASE_HEADER]: "open-sesame",
    });
    assert.equal(byHeader.status, 200);
    assert.equal(parseZip(byHeader.body).length, 2);

    // 3. 撤回后返回 410
    await admin.delete(`/api/artifacts/${id}/shares/${share.id}`);
    const revoked = await fetchRaw(server, "GET", `/api/shared/${share.token}/archive?k=${encodeURIComponent(accessKey)}`);
    assert.equal(revoked.status, 410);
  });
});
