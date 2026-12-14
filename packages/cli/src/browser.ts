/* 跨平台在默认浏览器中打开链接。测试或无头环境可通过 ARTKEEP_NO_BROWSER=1 禁用。 */

import { spawn } from "node:child_process";

export function openInBrowser(url: string): boolean {
  if (process.env.ARTKEEP_NO_BROWSER === "1") return false;
  try {
    const platform = process.platform;
    let command: string;
    let args: string[];
    if (platform === "darwin") {
      command = "open";
      args = [url];
    } else if (platform === "win32") {
      // 直接调用 rundll32，避免 cmd.exe 解析 & 等特殊字符
      command = "rundll32";
      args = ["url.dll,FileProtocolHandler", url];
    } else {
      command = "xdg-open";
      args = [url];
    }
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {
      // 无头环境或缺少打开命令时静默忽略，CLI 已经把链接打印出来了
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
