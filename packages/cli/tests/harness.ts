/* 命令行测试用的脚手架：起一个真实的服务端进程，建好账号、密钥和测试文件，再包一层顺手的命令行调用。
   服务端和命令行都是用户实际会跑的那份代码：服务端的入口、打好的命令行产物。 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, "../../..");
export const SERVER_ENTRY = path.join(REPO, "apps/server/src/main.ts");
export const CLI = path.join(REPO, "packages/cli/bin/artkeep.mjs");

export const ADMIN = { name: "王小明", handle: "wangxm", password: "password123" };

/** 外层环境里的 ARTKEEP_* 一律不带进子进程，免得开发机上的配置搅进测试 */
export function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("ARTKEEP_")) env[key] = value;
  }
  return env;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** 一个还没结束的进程，和它到目前的输出 */
export interface Background {
  stdout(): string;
  stderr(): string;
  done: Promise<RunResult>;
  /** 等标准输出里出现匹配的内容，返回匹配到的文字；进程先结束了就报错 */
  waitFor(pattern: RegExp, seconds?: number): Promise<string>;
}

/** 起一个 Node 脚本但不等它结束：设备码登录这类要一边跑一边配合的场景用 */
export function startNode(
  args: string[],
  options: { env?: NodeJS.ProcessEnv; cwd?: string } = {},
): Background {
  const child = spawn(process.execPath, args, {
    cwd: options.cwd ?? REPO,
    env: { ...cleanEnv(), ...options.env },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  // 标准输入是管道，不是终端：需要用户确认的操作在这种环境下会被拒绝，正是要测的情况
  child.stdin.end();
  const done = new Promise<RunResult>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
  return {
    stdout: () => stdout,
    stderr: () => stderr,
    done,
    async waitFor(pattern, seconds = 20) {
      for (let waited = 0; waited < seconds * 1000; waited += 100) {
        const found = pattern.exec(stdout);
        if (found) return found[0];
        if (child.exitCode !== null) throw new Error(`进程提前结束了（${child.exitCode}）：\n${stdout}\n${stderr}`);
        await delay(100);
      }
      child.kill();
      throw new Error(`等不到 ${pattern}：\n${stdout}\n${stderr}`);
    },
  };
}

/** 跑一个 Node 脚本，等它结束，收集全部输出 */
export async function runNode(
  args: string[],
  options: { env?: NodeJS.ProcessEnv; cwd?: string } = {},
): Promise<RunResult> {
  return startNode(args, options).done;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

export interface Site {
  base: string;
  /** 这个测试的临时目录：数据、测试文件、配置文件都在里面 */
  dir: string;
  /** 管理员的 API 密钥，三项权限都有 */
  key: string;
  /** 管理员的登录 Cookie，调管理接口用 */
  cookie: string;
  /** 跑一条命令行。默认已经带着服务端地址和密钥 */
  cli(args: string[], env?: NodeJS.ProcessEnv): Promise<RunResult>;
  /** 起一个跑到一半的命令行：返回的东西能读到目前的输出，也能等它结束 */
  startCli(args: string[], env?: NodeJS.ProcessEnv): Background;
  /** 以管理员身份调接口。写操作带上本站的 Origin */
  api(method: string, path: string, body?: unknown): Promise<Response>;
  /** 命令行子进程的环境变量：默认带着服务端地址、密钥和独立的配置文件 */
  cliEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  close(): Promise<void>;
}

const removeLater = (dir: string): void => {
  // Windows 上文件句柄要等进程完全退出才放开，所以多试几次
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
};

export async function startSite(): Promise<Site> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "artkeep-cli-test-"));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: REPO,
    env: { ...cleanEnv(), ARTKEEP_DATA_DIR: path.join(dir, "data"), ARTKEEP_SECRET: randomBytes(32).toString("hex"), PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  server.stdout.setEncoding("utf8");
  server.stdout.on("data", (chunk: string) => {
    log += chunk;
  });
  server.stderr.setEncoding("utf8");
  server.stderr.on("data", (chunk: string) => {
    log += chunk;
  });

  const stop = async () => {
    if (server.exitCode === null) {
      const exited = new Promise<void>((resolve) => server.once("close", () => resolve()));
      server.kill();
      await exited;
    }
    removeLater(dir);
  };

  try {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`服务端没有起来：\n${log}`);
      try {
        const health = await fetch(`${base}/api/health`);
        if (health.ok) break;
      } catch {
        // 还没开始监听，再等等
      }
      await delay(100);
    }

    // 第一个注册的账号是管理员
    const headers = { Origin: base, "Content-Type": "application/json" };
    const signup = await fetch(`${base}/api/auth/signup`, { method: "POST", headers, body: JSON.stringify(ADMIN) });
    if (!signup.ok) throw new Error(`建管理员失败：${signup.status} ${await signup.text()}`);
    const { user } = (await signup.json()) as { user: { id: string } };
    const cookie = signup.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
    const created = await fetch(`${base}/api/admin/api-keys`, {
      method: "POST",
      headers: { ...headers, Cookie: cookie },
      body: JSON.stringify({ name: "命令行测试", ownerId: user.id, scopes: ["publish", "read", "comment"] }),
    });
    if (!created.ok) throw new Error(`建密钥失败：${created.status} ${await created.text()}`);
    const key = ((await created.json()) as { secret: string }).secret;

    // 默认带着服务端地址、密钥和独立的配置文件；传 undefined 可以把某一项去掉，比如测「没登录」
    const envOf = (env: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
      ARTKEEP_SERVER: base,
      ARTKEEP_TOKEN: key,
      ARTKEEP_CONFIG: path.join(dir, "home", ".artkeep"),
      ARTKEEP_NO_BROWSER: "1",
      ...env,
    });

    return {
      base,
      dir,
      key,
      cookie,
      cli: (args, env) => runNode([CLI, ...args], { env: envOf(env) }),
      startCli: (args, env) => startNode([CLI, ...args], { env: envOf(env) }),
      cliEnv: envOf,
      api: (method, route, body) =>
        fetch(`${base}/api${route}`, {
          method,
          headers: { ...headers, Cookie: cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      close: stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** 测试用的文件：一个目录，里面有网页、数据、子目录里的文档，还有不该被发布的 .env */
export function writeFixtures(dir: string): string {
  const site = path.join(dir, "site");
  fs.mkdirSync(path.join(site, "assets"), { recursive: true });
  fs.writeFileSync(path.join(site, "index.html"), "<!doctype html><h1>季度报告</h1><p>收入增长 12%。</p>\n");
  fs.writeFileSync(path.join(site, "data.csv"), "月份,收入\n1月,100\n2月,112\n");
  fs.writeFileSync(path.join(site, "assets", "notes.md"), "# 备注\n\n数据来自财务系统。\n");
  fs.writeFileSync(path.join(site, "logo.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]));
  fs.writeFileSync(path.join(site, ".env"), "SECRET=should-not-be-published\n");
  fs.writeFileSync(path.join(site, ".env.example"), "SECRET=\n");
  return site;
}
