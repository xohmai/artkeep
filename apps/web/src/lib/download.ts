/* 下载原件：流式取回文件内容并汇报进度，再交给浏览器存盘。 */

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ArtifactFile } from "./types";
import { basename, formatBytes } from "./utils";
import { contentUrl, type SharedAccess } from "./content";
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
