/* 运行配置：都从环境变量来，没设就用默认值。 */

import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statfsSync, writeSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Config {
  /** 数据目录（绝对路径）。数据库、上传的文件和签名密钥都放在这里，备份和迁移只要带走这一个目录 */
  dataDir: string;
  host: string;
  port: number;
  /** 对外访问的地址，比如 http://artkeep.internal:8787。设了之后：请求里的 Host 和 Origin 都要和它对上 */
  origin: string | null;
  /** 在反向代理后面时打开。客户端地址和协议改从 X-Forwarded-For、X-Forwarded-Proto 里取 */
  trustProxy: boolean;
  /** 打包好的网页所在的目录。没有就只提供接口 */
  webDir: string | null;
  /** 存储配额（字节）。只用来在设置页显示用量，不会拦截上传；不设就取数据目录所在磁盘的容量 */
  quotaBytes: number | null;
  /** 签名用的密钥（十六进制）。用来签分享页取内容用的凭证 */
  secret: string;
}

const here = dirname(fileURLToPath(import.meta.url));

function readSecret(dataDir: string): string {
  const file = resolve(dataDir, "secret");
  if (existsSync(file)) {
    const saved = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(saved)) return saved;
    throw new Error(`${file} 的内容不是合法的密钥，请删掉它让服务端重新生成`);
  }
  const secret = randomBytes(32).toString("hex");
  mkdirSync(dirname(file), { recursive: true });
  // 0o600：只有运行服务端的账号能读
  const fd = openSync(file, "w", 0o600);
  writeSync(fd, secret);
  closeSync(fd);
  return secret;
}

/** 数据目录所在磁盘的容量。取不到时返回 null，设置页会显示「不限」 */
function diskCapacity(dataDir: string): number | null {
  try {
    mkdirSync(dataDir, { recursive: true });
    const fs = statfsSync(dataDir);
    return Number(fs.bsize) * Number(fs.blocks);
  } catch {
    return null;
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const dataDir = resolve(env.ARTKEEP_DATA_DIR ?? resolve(here, "../../data"));
  const port = Number(env.PORT ?? env.ARTKEEP_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`端口「${env.PORT ?? env.ARTKEEP_PORT}」不合法`);
  }
  const origin = env.ARTKEEP_ORIGIN?.trim().replace(/\/+$/, "") || null;
  if (origin && !isHttpOrigin(origin)) {
    throw new Error(`ARTKEEP_ORIGIN「${origin}」不合法，要写成 http://主机名[:端口]`);
  }
  const webDirSetting = env.ARTKEEP_WEB_DIR?.trim();
  const defaultWebDir = resolve(here, "../../web/dist");
  const webDir = webDirSetting ? resolve(webDirSetting) : existsSync(resolve(defaultWebDir, "index.html")) ? defaultWebDir : null;
  const quotaSetting = env.ARTKEEP_QUOTA_BYTES?.trim();
  let quotaBytes: number | null = null;
  if (quotaSetting) {
    const value = Number(quotaSetting);
    if (!Number.isInteger(value) || value <= 0) throw new Error(`ARTKEEP_QUOTA_BYTES「${quotaSetting}」不合法，要填大于 0 的整数`);
    quotaBytes = value;
  } else {
    quotaBytes = diskCapacity(dataDir);
  }
  const secret = env.ARTKEEP_SECRET?.trim() || readSecret(dataDir);
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error("ARTKEEP_SECRET 要是 64 位十六进制（32 字节）");

  return {
    dataDir,
    host: env.HOST?.trim() || "127.0.0.1",
    port,
    origin,
    trustProxy: env.ARTKEEP_TRUST_PROXY === "1",
    webDir,
    quotaBytes,
    secret,
  };
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.pathname === "/" && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}
