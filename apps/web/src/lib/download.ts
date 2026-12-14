/* 下载原件：取回整个文件，再交给浏览器存盘。 */

import { toast } from "sonner";
import type { ArtifactFile } from "./types";
import { basename } from "./utils";
import { contentUrl, type SharedAccess } from "./content";

/** 下载一个文件。取不下来时把原因提示出来 */
export function downloadFile(file: ArtifactFile, access?: SharedAccess): void {
  void (async () => {
    let response: Response;
    try {
      response = await fetch(contentUrl(file, access, { download: true }));
    } catch {
      throw new Error("连不上服务端，文件没有下载成功");
    }
    if (!response.ok) {
      let reason: string | undefined;
      try {
        reason = ((await response.json()) as { error?: { message?: string } }).error?.message;
      } catch {
        // 没有可读的 JSON 就用默认提示
      }
      throw new Error(reason ?? "文件没有下载成功，请稍后再试");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = basename(file.path);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  })().catch((error: unknown) => toast.error(error instanceof Error ? error.message : "文件没有下载成功，请稍后再试"));
}
