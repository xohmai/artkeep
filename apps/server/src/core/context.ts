/* 所有操作共用的上下文。每个函数都把它显式传进去，测试里就能每个用例用一套全新的数据。 */

import type { Db } from "../db/index.ts";
import type { Config } from "../config.ts";
import type { LocalStorage } from "../storage/local.ts";
import type { RateLimiter } from "./rate-limit.ts";

export interface AppContext {
  config: Config;
  db: Db;
  storage: LocalStorage;
  limiter: RateLimiter;
  /** 上传时暂存文件的地方。和数据目录在同一个盘上，入库时直接改名 */
  tempDir: string;
  /** CLI 轮询设备码登录结果的最短间隔。测试里调小 */
  devicePollIntervalMs: number;
  /** 当前时间（毫秒）。测试里可以改 */
  now: () => number;
}

export const now = (ctx: AppContext): number => ctx.now();
