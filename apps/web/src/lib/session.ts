/* 登录态。会话本身在服务端的 HttpOnly Cookie 里，网页拿不到也存不了，只知道现在是不是登录了、登录的是谁：
   打开页面时问一次服务端，之后一直用这个结果；登录、注册成功时记下用户，退出或被服务端拒绝（401）时清掉。 */

import { useSyncExternalStore } from "react";
import type { User } from "./types";

export type SessionState = { status: "unknown" } | { status: "signed-out" } | { status: "signed-in"; user: User };

const UNKNOWN: SessionState = { status: "unknown" };
const SIGNED_OUT: SessionState = { status: "signed-out" };

let state: SessionState = UNKNOWN;
let pending: Promise<SessionState> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSession(): SessionState {
  return state;
}

/** 登录或注册成功时传用户，退出时传 null */
export function setSession(user: User | null): void {
  state = user ? { status: "signed-in", user } : SIGNED_OUT;
  emit();
}

async function askServer(): Promise<SessionState> {
  let user: User | null = null;
  // 开发时服务端常常正在重启，失败就稍等再问一次
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch("/api/auth/session", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      user = ((await response.json()) as { user: User | null }).user;
      break;
    } catch {
      if (attempt === 1) {
        state = SIGNED_OUT;
        emit();
        return state;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 800));
    }
  }
  state = user ? { status: "signed-in", user } : SIGNED_OUT;
  emit();
  return state;
}

/** 确认登录状态。已经知道就直接给结果；正在问服务端时，后来的等同一个答案 */
export function ensureSession(): Promise<SessionState> {
  if (state.status !== "unknown") return Promise.resolve(state);
  pending ??= askServer().finally(() => {
    pending = null;
  });
  return pending;
}

const SERVER_SNAPSHOT: SessionState = UNKNOWN;

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, getSession, () => SERVER_SNAPSHOT);
}

/** 当前登录的成员；没登录时是 null。刚打开页面、还没问过服务端时也是 null */
export function useCurrentUser(): User | null {
  const session = useSession();
  return session.status === "signed-in" ? session.user : null;
}
