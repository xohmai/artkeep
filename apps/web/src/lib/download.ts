/* 下载原件：流式取回文件内容并汇报进度，再交给浏览器存盘。 */

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ArtifactFile } from "./types";
import { basename, formatBytes } from "./utils";
import { archiveUrl, contentUrl, type ArchiveTarget, type SharedAccess } from "./content";
import { setSession } from "./session";

export interface DownloadProgress {
  loaded: number;
  total: number;
  /** 0–100；服务端未提供长度且未知大小时为 null */
  percent: number | null;
}

const active = new Map<string, DownloadProgress>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setProgress(fileId: string, next: DownloadProgress): void {
  active.set(fileId, next);
  notify();
}

function clearProgress(fileId: string): void {
  if (!active.delete(fileId)) return;
  notify();
}

/** 订阅指定文件的下载进度；未在下载时返回 null。 */
export function useDownloadProgress(fileId: string | undefined): DownloadProgress | null {
  return useSyncExternalStore(
    subscribe,
    () => (fileId ? (active.get(fileId) ?? null) : null),
    () => null,
  );
}

/** 下载一个文件。带实时进度提示，同一文件下载中时不重复发起；取不下来时把原因提示出来 */
export function downloadFile(file: ArtifactFile, access?: SharedAccess): void {
  if (active.has(file.id)) return;

  const name = basename(file.path);
  const toastId = `download:${file.id}`;
  const knownTotal = file.size > 0 ? file.size : 0;

  setProgress(file.id, { loaded: 0, total: knownTotal, percent: knownTotal > 0 ? 0 : null });
  toast.loading(`正在下载 ${name}`, {
    id: toastId,
    description: knownTotal > 0 ? `0% · 0 B / ${formatBytes(knownTotal)}` : "正在连接…",
  });

  void (async () => {
    let response: Response;
    try {
      response = await fetch(contentUrl(file, access, { download: true }));
    } catch {
      throw new Error("连不上服务端，文件没有下载成功");
    }
    if (response.status === 401 && !access) setSession(null);
    if (!response.ok) {
      let reason: string | undefined;
      try {
        reason = ((await response.json()) as { error?: { message?: string } }).error?.message;
      } catch {
        // 没有可读的 JSON 就用默认提示
      }
      throw new Error(reason ?? "文件没有下载成功，请稍后再试");
    }

    const headerLen = Number(response.headers.get("content-length"));
    const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : knownTotal;

    let blob: Blob;
    if (response.body) {
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0;
      let lastEmit = 0;

      const emit = (force = false) => {
        const now = performance.now();
        if (!force && now - lastEmit < 120) return;
        lastEmit = now;
        const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
        setProgress(file.id, { loaded, total, percent });
        toast.loading(`正在下载 ${name}`, {
          id: toastId,
          description:
            percent !== null
              ? `${percent}% · ${formatBytes(loaded)} / ${formatBytes(total)}`
              : `已下载 ${formatBytes(loaded)}`,
        });
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value as BlobPart);
            loaded += value.byteLength;
            emit();
          }
        }
      } catch {
        throw new Error("下载中断，请检查网络后重试");
      }
      emit(true);
      const contentType = response.headers.get("content-type") ?? file.contentType;
      blob = new Blob(chunks, contentType ? { type: contentType } : undefined);
    } else {
      blob = await response.blob();
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast.success(`已下载 ${name}`, { id: toastId, description: undefined, duration: 2500 });
  })()
    .catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "文件没有下载成功，请稍后再试", {
        id: toastId,
        description: undefined,
      });
    })
    .finally(() => {
      clearProgress(file.id);
    });
}

/** 整版打包下载在进度表里的唯一键 */
export function archiveDownloadKey(target: ArchiveTarget): string {
  return target.kind === "member"
    ? `archive:${target.artifactId}:v${target.versionNumber}`
    : `archive:shared:${target.access.token}`;
}

function archiveErrorMessage(status: number, shared: boolean): string {
  if (status === 401) return "登录已过期，请重新登录后再试";
  if (status === 403) return shared ? "这条链接只能在线查看，不能下载" : "你没有权限下载这个工件";
  if (status === 404) return "文件不存在或已从磁盘移走，无法打包下载";
  if (status === 410) return "这条分享链接已失效或被撤回";
  if (status === 429) return "请求太频繁，请稍后再试";
  return "压缩包准备失败，请稍后再试";
}

/** 整版打包下载（ZIP）：先发 HEAD 预检权限和文件存在性，通过后交由浏览器原生流式落盘，避免大包占满页面内存 */
export function downloadArchive(target: ArchiveTarget, options: { fileCount: number }): void {
  const key = archiveDownloadKey(target);
  if (active.has(key)) return;

  const url = archiveUrl(target);
  const toastId = `download:${key}`;
  setProgress(key, { loaded: 0, total: 0, percent: null });
  toast.loading("正在准备压缩包…", { id: toastId });

  void (async () => {
    let response: Response;
    try {
      response = await fetch(url, { method: "HEAD" });
    } catch {
      throw new Error("连不上服务端，压缩包没有下载成功");
    }
    if (response.status === 401 && target.kind === "member") setSession(null);
    if (!response.ok) {
      throw new Error(archiveErrorMessage(response.status, target.kind === "shared"));
    }

    const link = document.createElement("a");
    link.href = url;
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.success(`已开始下载压缩包（${options.fileCount} 个文件）`, { id: toastId, duration: 2500 });
    await new Promise((resolve) => window.setTimeout(resolve, 600));
  })()
    .catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "压缩包没有下载成功，请稍后再试", { id: toastId });
    })
    .finally(() => {
      clearProgress(key);
    });
}
