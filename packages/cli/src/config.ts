/* 本机登录凭证管理。
   默认保存在 ~/.artkeep（权限 0600），环境变量 ARTKEEP_SERVER / ARTKEEP_TOKEN 和命令行参数优先级更高。 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { User } from "@artkeep/contract/types";
import { CliError } from "./errors.ts";

export interface StoredConfig {
  server: string;
  token: string;
  user?: Pick<User, "id" | "name" | "handle">;
  keyPrefix?: string;
}

export interface AuthOverrides {
  server?: string;
  token?: string;
  configPath?: string;
}

export function defaultConfigPath(): string {
  return process.env.ARTKEEP_CONFIG?.trim() || path.join(os.homedir(), ".artkeep");
}

/** 规范化服务端地址：补全协议、去掉末尾斜杠 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new CliError("请提供服务端地址，例如 http://localhost:8787", "missing_server");
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new CliError(`服务端地址格式不对：${raw}`, "invalid_server");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CliError(`服务端地址只支持 http 或 https：${raw}`, "invalid_server");
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/, "");
}

export function readConfig(configPath = defaultConfigPath()): StoredConfig | null {
  let raw: string;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new CliError(`无法读取配置文件 ${configPath}：${(error as Error).message}`, "config_read_failed");
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredConfig>;
    if (typeof parsed.server !== "string" || typeof parsed.token !== "string") return null;
    return {
      server: normalizeServerUrl(parsed.server),
      token: parsed.token.trim(),
      user: parsed.user,
      keyPrefix: parsed.keyPrefix,
    };
  } catch {
    throw new CliError(`配置文件格式已损坏：${configPath}，请重新运行 artkeep login`, "config_corrupt");
  }
}

export function writeConfig(config: StoredConfig, configPath = defaultConfigPath()): void {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = `${JSON.stringify({ ...config, server: normalizeServerUrl(config.server) }, null, 2)}\n`;
  fs.writeFileSync(configPath, payload, { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(configPath, 0o600);
  } catch {
    // Windows 等文件系统忽略 POSIX 权限位
  }
}

export function clearConfig(configPath = defaultConfigPath()): boolean {
  try {
    fs.unlinkSync(configPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new CliError(`无法删除配置文件 ${configPath}：${(error as Error).message}`, "config_delete_failed");
  }
}

/** 按 命令行参数 > 环境变量 > ~/.artkeep 顺序取服务端地址和令牌 */
export function resolveAuth(overrides: AuthOverrides = {}): { server: string; token: string } {
  const saved = readConfig(overrides.configPath);
  const rawServer = overrides.server?.trim() || process.env.ARTKEEP_SERVER?.trim() || saved?.server || "";
  const token = overrides.token?.trim() || process.env.ARTKEEP_TOKEN?.trim() || saved?.token || "";
  if (!rawServer || !token) {
    throw new CliError("还没有登录 Artkeep。请先运行 artkeep login，或设置 ARTKEEP_SERVER 和 ARTKEEP_TOKEN", "not_logged_in");
  }
  return { server: normalizeServerUrl(rawServer), token };
}

export function resolveOptionalServer(overrides: AuthOverrides = {}): string | null {
  const saved = readConfig(overrides.configPath);
  const raw = overrides.server?.trim() || process.env.ARTKEEP_SERVER?.trim() || saved?.server || "";
  return raw ? normalizeServerUrl(raw) : null;
}
