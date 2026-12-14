/* 每个子命令共用的东西：连接选项、取值方式。单独放一个文件，命令模块和入口就不用互相引用。 */

import type { Command } from "commander";
import type { AuthOverrides } from "./config.ts";

/** 每个子命令都带上这三个选项，写在前缀命令之后也行。真正取值时和环境变量、~/.artkeep 一起按优先级合并 */
export function addConnectionOptions(command: Command): Command {
  return command
    .option("--server <地址>", "Artkeep 服务端地址，也可用环境变量 ARTKEEP_SERVER")
    .option("--token <密钥>", "API 密钥，也可用环境变量 ARTKEEP_TOKEN")
    .option("--config <文件>", "保存登录凭证的文件，默认 ~/.artkeep");
}

/** 重复出现的选项收集成数组 */
export function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

/** 命令行上的连接选项，交给 config 模块和环境变量、配置文件合并 */
export function overridesOf(command: Command): AuthOverrides {
  const options = command.optsWithGlobals() as { server?: string; token?: string; config?: string };
  return { server: options.server, token: options.token, configPath: options.config };
}

/**
 * 一个命令的全部选项值。要一律从这里取，不要用 action 回调的第二个参数：
 * 根命令和子命令都定义了的选项（比如 --token），子命令自己的 opts() 里是拿不到的。
 */
export function settingsOf<T>(command: Command): T {
  return command.optsWithGlobals() as T;
}

interface Options {
  json?: boolean;
}

/** 脚本和 agent 要的是原样的 JSON，不要给人看的排版 */
export function wantsJson(command: Command): boolean {
  return (command.optsWithGlobals() as Options).json === true;
}

export const JSON_FLAG = "--json";
export const JSON_HELP = "输出 JSON，方便脚本和 agent 读取";
