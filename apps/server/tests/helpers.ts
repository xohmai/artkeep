/* 测试用的脚手架：起一个全新的服务端（独立的数据目录、可控的时钟），再包一层顺手的请求客户端。 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import type { Config } from "../src/config.ts";
import { users } from "../src/db/schema.ts";
import { createApp } from "../src/http/app.ts";
import type { AppEnv } from "../src/http/request.ts";
import type { AppContext } from "../src/core/context.ts";

/** 测试里所有请求的站点地址。Host 和 Origin 都用它 */
export const ORIGIN = "http://localhost";
/** 和真实默认值一致 */
export const PASSWORD = "password123";

export interface Clock {
  now: number;
  advance(ms: number): void;
}

export interface TestServer {
  app: Hono<AppEnv>;
  ctx: AppContext;
  dataDir: string;
  clock: Clock;
  close(): void;
}

export function startServer(overrides: Partial<Config> = {}, options: { devicePollIntervalMs?: number } = {}): TestServer {
  const dataDir = mkdtempSync(join(tmpdir(), "artkeep-test-"));
  const clock: Clock = {
    now: Date.now(),
    advance(ms) {
      this.now += ms;
    },
  };
  const config: Config = {
    dataDir,
    host: "127.0.0.1",
    port: 0,
    origin: null,
    trustProxy: false,
    webDir: null,
    quotaBytes: 20 * 1024 ** 3,
    secret: "ab".repeat(32),
    ...overrides,
  };
  const running = createApp(config, { now: () => clock.now, devicePollIntervalMs: options.devicePollIntervalMs ?? 0 });
  return {
    app: running.app,
    ctx: running.ctx,
    dataDir,
    clock,
    close() {
      running.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export interface TestResponse {
  status: number;
  headers: Headers;
  text: string;
  /** 响应体按 JSON 解析。类型只是方便调用方，运行时不做检查 */
  json: <T = Record<string, any>>() => T;
}
interface RequestOptions {
  json?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  /** 带着登录 Cookie 的请求默认带上本站的 Origin，模拟浏览器。要测来源校验时自己传 headers */
  noOrigin?: boolean;
}

/** 一个访客。可以带着登录 Cookie，也可以带着 API 密钥 */
export class TestClient {
  cookie: string | null = null;
  bearer: string | null = null;
  readonly app: Hono<AppEnv>;

  constructor(app: Hono<AppEnv>) {
    this.app = app;
  }

  async request(method: string, path: string, options: RequestOptions = {}): Promise<TestResponse> {
    const headers = new Headers(options.headers);
    let body: string | FormData | undefined;
    if (options.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(options.json);
    } else if (options.form) {
      body = options.form;
    }
    if (this.cookie) headers.set("cookie", `artkeep_session=${this.cookie}`);
    if (this.bearer) headers.set("authorization", `Bearer ${this.bearer}`);
    // 浏览器发跨站才会缺 Origin 的场景由测试自己指定；这里默认补上，和网页的行为一致
    if (this.cookie && !options.noOrigin && method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
    const response = await this.app.request(ORIGIN + path, { method, headers, body });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie?.startsWith("artkeep_session=")) {
      const value = /artkeep_session=([^;]+)/.exec(setCookie)?.[1];
      if (value) this.cookie = value;
      else if (/Max-Age=0\b/.test(setCookie)) this.cookie = null;
    }
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: <T = Record<string, any>>(): T => JSON.parse(text) as T,
    };
  }

  get(path: string, options: RequestOptions = {}) {
    return this.request("GET", path, options);
  }

  post(path: string, options: RequestOptions = {}) {
    return this.request("POST", path, options);
  }

  patch(path: string, options: RequestOptions = {}) {
    return this.request("PATCH", path, options);
  }

  delete(path: string, options: RequestOptions = {}) {
    return this.request("DELETE", path, options);
  }
}

/** 带着某把密钥的访客 */
export function withKey(server: TestServer, secret: string): TestClient {
  const client = new TestClient(server.app);
  client.bearer = secret;
  return client;
}

/** 第一个注册的账号，会成为管理员 */
export async function signUpAdmin(server: TestServer, handle = "admin"): Promise<TestClient> {
  const client = new TestClient(server.app);
  const response = await client.post("/api/auth/signup", { json: { name: "管理员", handle, password: PASSWORD } });
  if (response.status !== 200) throw new Error(`注册管理员失败：${response.status} ${response.text}`);
  return client;
}

/** 管理员添加一位成员并登录 */
export async function addMember(server: TestServer, admin: TestClient, handle: string, role: "admin" | "member" = "member"): Promise<TestClient> {
  const created = await admin.post("/api/admin/members", { json: { name: `成员${handle}`, handle, password: PASSWORD, role } });
  if (created.status !== 200) throw new Error(`添加成员失败：${created.status} ${created.text}`);
  const client = new TestClient(server.app);
  const login = await client.post("/api/auth/login", { json: { handle, password: PASSWORD } });
  if (login.status !== 200) throw new Error(`成员登录失败：${login.status} ${login.text}`);
  return client;
}

/** 管理员创建一把密钥 */
export async function createKey(
  admin: TestClient,
  input: { name: string; ownerId: string; scopes: string[]; expiresDays?: number | null },
): Promise<{ key: any; secret: string }> {
  const response = await admin.post("/api/admin/api-keys", {
    json: { name: input.name, ownerId: input.ownerId, scopes: input.scopes, expiresDays: input.expiresDays ?? null },
  });
  if (response.status !== 200) throw new Error(`创建密钥失败：${response.status} ${response.text}`);
  return response.json();
}

export interface UploadInput {
  meta: Record<string, unknown>;
  /** 相对路径 → 内容 */
  files: Record<string, string | Uint8Array>;
}

/** 按 multipart 的约定拼一个上传：meta 在前，文件按给定的顺序 */
export function uploadForm({ meta, files }: UploadInput): FormData {
  const form = new FormData();
  form.append("meta", JSON.stringify(meta));
  for (const [path, content] of Object.entries(files)) {
    form.append(path, new Blob([content], { type: "application/octet-stream" }), path.split("/").pop() ?? "file");
  }
  return form;
}

export async function publish(client: TestClient, input: UploadInput, artifactId?: string): Promise<TestResponse> {
  const form = uploadForm(input);
  return artifactId === undefined
    ? client.post("/api/artifacts", { form })
    : client.post(`/api/artifacts/${artifactId}/versions`, { form });
}

export const DAY = 86_400_000;
export const HOUR = 3_600_000;

/** 某个版本的第一个文件 */
export function mainFile(artifact: { versions: { files: { id: string; path: string }[] }[] }): { id: string; path: string } {
  const latest = artifact.versions[artifact.versions.length - 1];
  return latest.files[0];
}

/** 造一个所有者并创建一把密钥，返回带密钥的访客 */
export async function makeKeyClient(server: TestServer, admin: TestClient, handle: string, scopes: string[]): Promise<TestClient> {
  const owner = server.ctx.db.select().from(users).all().find((row) => row.handle === handle);
  if (!owner) throw new Error(`没有这个成员：${handle}`);
  const created = await createKey(admin, { name: `${handle} 的密钥`, ownerId: owner.id, scopes });
  return withKey(server, created.secret);
}
