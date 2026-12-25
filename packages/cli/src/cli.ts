/* 命令行入口：装配各个子命令，统一处理出错时的提示和退出码。 */

import { createRequire } from "node:module";
import { Command } from "commander";
import { addConnectionOptions } from "./program.ts";
import { CliError, errorMessage } from "./errors.ts";
import { addAuthCommands } from "./commands/auth.ts";
import { addPublishCommand } from "./commands/publish.ts";
import { addUpdateCommand } from "./commands/update.ts";
import { addListCommand } from "./commands/list.ts";
import { addGetCommand } from "./commands/get.ts";
import { addOpenCommand } from "./commands/open.ts";
import { addCommentCommand } from "./commands/comment.ts";
import { addShareCommands } from "./commands/share.ts";
import { addMcpCommand } from "./commands/mcp.ts";

const require = createRequire(import.meta.url);
const { version } = require("../package.json") as { version: string };

export function buildProgram(): Command {
  const program = new Command();
  program
    .name("artkeep")
    .description("把文件、文档和数据发布到自己的 Artkeep 工件库，随时查阅、分享和交接")
    .version(version)
    .addHelpText(
      "after",
      "\n文档与源码:\n  官网  https://xohmai.github.io/artkeep-landing/\n  仓库  https://github.com/xohmai/artkeep\n",
    )
    .showHelpAfterError();
  addConnectionOptions(program);
  addAuthCommands(program);
  addPublishCommand(program);
  addUpdateCommand(program);
  addListCommand(program);
  addGetCommand(program);
  addOpenCommand(program);
  addCommentCommand(program);
  addShareCommands(program);
  addMcpCommand(program);
  return program;
}

export async function runCli(argv: string[]): Promise<number> {
  const program = buildProgram();
  try {
    await program.parseAsync(argv);
    return 0;
  } catch (error) {
    process.stderr.write(`artkeep: ${errorMessage(error)}\n`);
    return error instanceof CliError ? error.exitCode : 1;
  }
}
