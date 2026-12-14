/* 同一个进程顺手提供打包好的网页。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TestClient, startServer } from "./helpers.ts";

const INDEX = "<!doctype html><html><body>Artkeep</body></html>";

describe("静态网页", () => {
  let webDir: string;

  beforeEach(() => {
    webDir = mkdtempSync(join(tmpdir(), "artkeep-web-"));
    mkdirSync(join(webDir, "assets"));
    writeFileSync(join(webDir, "index.html"), INDEX);
    writeFileSync(join(webDir, "assets", "app.abc123.js"), "console.log('app')");
    writeFileSync(join(webDir, "favicon.svg"), "<svg/>");
    writeFileSync(join(webDir, "decoder.wasm"), new Uint8Array([0x00, 0x61, 0x73, 0x6d]));
  });

  afterEach(() => {
    rmSync(webDir, { recursive: true, force: true });
  });

  it("入口、前端路由和静态资源", async () => {
    const server = startServer({ webDir });
    try {
      const guest = new TestClient(server.app);
      const root = await guest.get("/");
      assert.equal(root.status, 200);
      assert.equal(root.text, INDEX);
      assert.equal(root.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(root.headers.get("cache-control"), "no-cache");
      assert.equal(root.headers.get("x-frame-options"), "DENY");
      assert.equal(root.headers.get("x-content-type-options"), "nosniff");

      // 其它地址都回入口文件，交给前端路由
      const route = await guest.get("/a/k3f9x2?page=2");
      assert.equal(route.status, 200);
      assert.equal(route.text, INDEX);
      assert.equal((await guest.get("/admin/members")).status, 200);
      assert.equal((await guest.get("/s/abcdefghijklmnop")).text, INDEX);

      // 带内容哈希的资源可以长期缓存
      const asset = await guest.get("/assets/app.abc123.js");
      assert.equal(asset.text, "console.log('app')");
      assert.equal(asset.headers.get("content-type"), "text/javascript; charset=utf-8");
      assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
      assert.equal(asset.headers.get("content-length"), "18");

      const icon = await guest.get("/favicon.svg");
      assert.equal(icon.headers.get("content-type"), "image/svg+xml");
      assert.equal(icon.headers.get("cache-control"), "public, max-age=3600");

      const wasm = await guest.get("/decoder.wasm");
      assert.equal(wasm.status, 200);
      assert.equal(wasm.headers.get("content-type"), "application/wasm");
    } finally {
      server.close();
    }
  });

  it("找不到的资源是 404，不能借路径跑到目录外面", async () => {
    const server = startServer({ webDir });
    try {
      const guest = new TestClient(server.app);
      assert.equal((await guest.get("/assets/missing.js")).status, 404);
      assert.equal((await guest.get("/favicon.png")).status, 404);
      assert.equal((await guest.get("/%2e%2e/%2e%2e/package.json")).status, 404);
      assert.equal((await guest.get("/assets/..%2f..%2f..%2fpackage.json")).status, 404);
      assert.equal((await guest.get("/%E0%A4%A")).status, 404);
      // 网页路由不抢接口的地址
      const api = await guest.get("/api/does-not-exist");
      assert.equal(api.status, 404);
      assert.equal(api.json().error.code, "not_found");
      assert.deepEqual((await guest.get("/api/health")).json(), { ok: true });
    } finally {
      server.close();
    }
  });

  it("没有打包好的网页时只提供接口", async () => {
    const server = startServer();
    try {
      const guest = new TestClient(server.app);
      assert.equal((await guest.get("/")).status, 404);
      assert.equal((await guest.get("/api/health")).status, 200);
    } finally {
      server.close();
    }
  });

  it("配了网页目录但里面没有入口文件时，给出构建提示", async () => {
    const empty = mkdtempSync(join(tmpdir(), "artkeep-empty-"));
    const server = startServer({ webDir: empty });
    try {
      const root = await new TestClient(server.app).get("/");
      assert.equal(root.status, 404);
      assert.match(root.text, /网页还没有构建/);
    } finally {
      server.close();
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("所有响应都带上基本的安全头", async () => {
    const server = startServer({ webDir });
    try {
      const response = await new TestClient(server.app).get("/api/auth/options");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("referrer-policy"), "same-origin");
      assert.equal(response.headers.get("x-frame-options"), "DENY");
    } finally {
      server.close();
    }
  });
});
