/* 主题：默认深色，选择记在这台设备上。真正生效靠 html 上的 data-theme，
   样式表按它覆盖变量。index.html 里有一小段内联脚本在首屏渲染前先读一次，避免闪一下。 */

import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const KEY = "artkeep.ui.theme";

const listeners = new Set<() => void>();

export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function apply(theme: Theme) {
  const root = document.documentElement;
  if (theme === "light") root.setAttribute("data-theme", "light");
  else root.removeAttribute("data-theme");
  // 滚动条、表单控件这些浏览器自带的部件跟着变
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", theme);
  const bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.setAttribute("content", theme === "light" ? "#f3efe6" : "#0e0d0b");
}

export function setTheme(theme: Theme) {
  try {
    if (theme === "light") localStorage.setItem(KEY, "light");
    else localStorage.removeItem(KEY);
  } catch {
    // 存不了就只在这次访问里生效
  }
  apply(theme);
  for (const listener of listeners) listener();
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getTheme,
    () => "dark",
  );
}
