/* 启动本地 MCP 服务。 */

import type { Command } from "commander";
import { resolveAuth } from "../config.ts";
import { runMcpServer } from "../mcp.ts";
import { addConnectionOptions, overridesOf } from "../program.ts";

export function addMcpCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("mcp")
      .description(
        "启动本地 MCP 服务（stdio），给 agent 用。它直接读取本机的文件，所以只能发布它启动时所在目录里的东西。" +
          "凭证用 artkeep login 保存的，或者环境变量 ARTKEEP_SERVER 和 ARTKEEP_TOKEN",
      ),
  ).action(async (_options: unknown, command: Command) => {
    const auth = resolveAuth(overridesOf(command));
    await runMcpServer({ server: auth.server, token: auth.token });
  });
}
