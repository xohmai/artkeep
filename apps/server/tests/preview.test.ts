/* 签名沙箱预览通道：多文件 HTML、ES Module、CSS/字体加载、沙箱隔离头以及失效回收。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { HOUR, TestClient, publish, signUpAdmin, startServer, type TestServer } from "./helpers.ts";

describe("签名沙箱预览", () => {
  let server: TestServer;
  let admin: TestClient;
  let guest: TestClient;

  beforeEach(async () => {
    server = startServer();
    admin = await signUpAdmin(server);
    guest = new TestClient(server.app);
  });

  afterEach(() => {
    server.close();
  });

  it("成员预览多文件网页：正确带沙箱 CSP、CORS、改写根路径并支持相对资源", async () => {
    const html = '<!doctype html><html><head><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/main.js"></script></head><body><div id="app"></div></body></html>';
    const css = "@font-face { src: url(/assets/font.woff2); } body { color: red; }";
    const js = 'import { x } from "./chunk.js"; console.log(x);';
    const chunk = "export const x = 42;";
    const created = await publish(admin, {
      meta: { title: "前端打包产物", mainPath: "index.html" },
      files: {
        "index.html": html,
        "assets/app.css": css,
        "assets/main.js": js,
        "assets/chunk.js": chunk,
        "assets/font.woff2": new Uint8Array([0x77, 0x4f, 0x46, 0x32]),
      },
    });
    assert.equal(created.status, 200);
    const id = created.json().id as string;

    // 没登录不能领预览凭证
    assert.equal((await guest.get(`/api/artifacts/${id}/versions/1/preview-token`)).status, 401);

    const tokenRes = await admin.get(`/api/artifacts/${id}/versions/1/preview-token`);
    assert.equal(tokenRes.status, 200);
    const { token } = tokenRes.json() as { token: string; expiresAt: number };
    const prefix = `/api/preview/${encodeURIComponent(token)}/`;

    // 预览请求不带登录 Cookie 也能按签名取出资源
    const page = await guest.get(`${prefix}index.html`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(page.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(page.headers.get("access-control-allow-origin"), "*");
    assert.equal(page.headers.get("referrer-policy"), "no-referrer");
    const csp = page.headers.get("content-security-policy") ?? "";
    assert.match(csp, /sandbox allow-scripts/);
    assert.doesNotMatch(csp, /allow-same-origin/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.ok(page.text.includes(`href="${prefix}assets/app.css"`));
    assert.ok(page.text.includes(`src="${prefix}assets/main.js"`));

    const style = await guest.get(`${prefix}assets/app.css`);
    assert.equal(style.status, 200);
    assert.equal(style.headers.get("content-type"), "text/css; charset=utf-8");
    assert.ok(style.text.includes(`url("${prefix}assets/font.woff2")`));

    const script = await guest.get(`${prefix}assets/main.js`);
    assert.equal(script.status, 200);
    assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.equal(script.headers.get("access-control-allow-origin"), "*");
    assert.equal(script.headers.get("content-disposition"), null);

    const font = await guest.get(`${prefix}assets/font.woff2`);
    assert.equal(font.status, 200);
    assert.equal(font.headers.get("content-type"), "font/woff2");

    // 篡改签名、越界路径、过期后一律拒绝
    assert.equal((await guest.get(`/api/preview/${token}bad/index.html`)).status, 403);
    assert.equal((await guest.get(`${prefix}..%2f..%2fpackage.json`)).status, 404);

    server.clock.advance(13 * HOUR);
    assert.equal((await guest.get(`${prefix}index.html`)).status, 410);
  });

  it("公开分享页的预览凭证在撤回分享后立即失效", async () => {
    const created = await publish(admin, {
      meta: { title: "分享网页" },
      files: { "index.html": "<h1>Hi</h1>" },
    });
    const id = created.json().id as string;
    const shareRes = await admin.post(`/api/artifacts/${id}/shares`, { json: { passphrase: "secret", allowDownload: false } });
    const share = shareRes.json() as { id: string; token: string };

    // 没口令/凭证不能领预览凭证
    assert.equal((await guest.get(`/api/shared/${share.token}/preview-token`)).status, 403);

    const visited = await guest.post(`/api/shared/${share.token}/access`, { json: { passphrase: "secret" } });
    const { accessKey } = visited.json() as { accessKey: string };

    const tokenRes = await guest.get(`/api/shared/${share.token}/preview-token?k=${encodeURIComponent(accessKey)}`);
    assert.equal(tokenRes.status, 200);
    const { token } = tokenRes.json() as { token: string };
    assert.equal((await guest.get(`/api/preview/${encodeURIComponent(token)}/index.html`)).status, 200);

    // 撤回分享后，已发出的预览凭证立即作废
    assert.equal((await admin.delete(`/api/artifacts/${id}/shares/${share.id}`)).status, 200);
    assert.equal((await guest.get(`/api/preview/${encodeURIComponent(token)}/index.html`)).status, 410);
  });
});
