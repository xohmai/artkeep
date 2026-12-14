/* CLI 和 MCP 共用的错误类型与文字整理。 */

import { ApiError } from "@artkeep/contract";

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: number;

  constructor(message: string, code = "cli_error", exitCode = 1) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof CliError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}
