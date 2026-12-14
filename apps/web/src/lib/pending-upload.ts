/* 跨页面传递待上传的文件：拖拽落在任意页面都会带着文件去发布页。 */

import { useSyncExternalStore } from "react";
import type { LocalFile } from "./drop";

let files: LocalFile[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export const pendingUpload = {
  set(next: LocalFile[]) {
    files = next;
    emit();
  },
  clear() {
    if (files.length === 0) return;
    files = [];
    emit();
  },
  get: () => files,
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePendingUpload(): LocalFile[] {
  return useSyncExternalStore(subscribe, pendingUpload.get, () => []);
}
