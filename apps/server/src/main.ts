/* 启动入口：读配置、装应用、开始监听。收到停止信号时先关监听再关数据库。 */

import { serve } from "@hono/node-server";
import { loadConfig } from "./config.ts";
import { createApp } from "./http/app.ts";

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`配置有误：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const running = createApp(config);
const server = serve({ fetch: running.app.fetch, hostname: config.host, port: config.port }, (info) => {
  const shown = config.origin ?? `http://${config.host === "0.0.0.0" ? "本机地址" : config.host}:${info.port}`;
  console.log(`Artkeep 已启动：${shown}`);
  console.log(`数据目录：${config.dataDir}`);
  if (config.webDir === null) {
    console.log("没有找到打包好的网页，现在只提供接口。构建网页：pnpm --filter @artkeep/web build");
  }
});

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  server.close(() => {
    running.close();
    process.exit(0);
  });
  // 5 秒内没关完就直接退出
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
