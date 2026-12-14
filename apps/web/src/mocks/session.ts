/* 登录态：演示阶段放在 localStorage 里，之后换成服务端的 HttpOnly Cookie 会话。 */

import { useSyncExternalStore } from "react";
import type { User } from "@/lib/types";
import { getDb } from "./db";

const KEY = "artkeep.mock.session.v1";

interface SessionRecord {
  userId: string;
  loggedInAt: number;
}

const listeners = new Set<() => void>();

function read(): SessionRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SessionRecord) : null;
  } catch {
    return null;
  }
}

function write(record: SessionRecord | null) {
  try {
    if (record) localStorage.setItem(KEY, JSON.stringify(record));
    else localStorage.removeItem(KEY);
  } catch {
    // 存不了就只在内存里保持登录
  }
  for (const listener of listeners) listener();
}

export function currentUser(): User | null {
  const record = read();
  if (!record) return null;
  const user = getDb().users.find((item) => item.id === record.userId);
  // 被管理员停用的成员，即使本地还留着登录态，也当作没登录
  if (!user || user.status === "disabled") return null;
  return user;
}

export function signIn(userId: string): User {
  const user = getDb().users.find((item) => item.id === userId);
  if (!user) throw new Error("用户不存在");
  write({ userId, loggedInAt: Date.now() });
  return user;
}

export function signOut() {
  write(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCurrentUser(): User | null {
  return useSyncExternalStore(subscribe, currentUser, () => null);
}
