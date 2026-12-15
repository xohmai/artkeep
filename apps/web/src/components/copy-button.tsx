import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], dialog';

function fallbackCopy(text: string, anchor?: HTMLElement | null): boolean {
  // 放在当前激活的弹层/菜单容器内：Radix Dialog / DropdownMenu 的 FocusScope 会锁住焦点，
  // 挂在 document.body 上的 textarea 会被抢走焦点导致选区为空、静默复制失败
  const ref = anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const container = ref?.closest<HTMLElement>(OVERLAY_SELECTOR) ?? document.body;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "-9999px";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";
  container.appendChild(area);
  area.focus({ preventScroll: true });
  area.select();
  area.setSelectionRange(0, text.length);

  // 同时拦截 copy 事件直接写入 clipboardData，既能确保精确文本写入，也能真实确认浏览器是否触发了复制
  let intercepted = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text);
    intercepted = true;
  };
  document.addEventListener("copy", onCopy, true);

  try {
    const ok = document.execCommand("copy");
    const selected =
      document.activeElement === area &&
      typeof area.selectionStart === "number" &&
      area.value.slice(area.selectionStart, area.selectionEnd) === text;
    return ok && (intercepted || selected);
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", onCopy, true);
    container.removeChild(area);
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }
}

export async function writeClipboard(text: string, anchor?: HTMLElement | null): Promise<boolean> {
  // 非安全上下文（如局域网 HTTP IP）下 navigator.clipboard 不存在，直接同步走 fallback，保留用户点击手势
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 权限被拒等情况退回 execCommand
    }
  }
  return fallbackCopy(text, anchor);
}

export function useCopy(resetAfter = 1600) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), resetAfter);
    return () => window.clearTimeout(timer);
  }, [copied, resetAfter]);
  const copy = async (text: string, onCopied?: () => void, anchor?: HTMLElement | null): Promise<boolean> => {
    const ok = await writeClipboard(text, anchor);
    if (ok) {
      setCopied(true);
      onCopied?.();
    } else {
      toast.error("复制失败，请手动选中文本复制");
    }
    return ok;
  };
  return { copied, copy };
}

interface CopyButtonProps {
  value: string;
  /** 显示文字时用的标签，默认「复制」 */
  label?: string;
  onCopied?: () => void;
  variant?: "ghost" | "outline" | "secondary";
  size?: "sm" | "default" | "icon-sm" | "icon";
  className?: string;
  /** 传了就显示成带文字的按钮 */
  withText?: boolean;
  title?: string;
}

export function CopyButton({ value, label = "复制", onCopied, variant = "ghost", size = "icon-sm", className, withText, title }: CopyButtonProps) {
  const { copied, copy } = useCopy();
  return (
    <Button
      type="button"
      variant={variant}
      size={withText ? "sm" : size}
      className={cn(copied && "text-copper-text", className)}
      title={title ?? (copied ? "已复制" : label)}
      aria-label={copied ? "已复制" : label}
      onClick={(event) => {
        event.stopPropagation();
        void copy(value, onCopied, event.currentTarget);
      }}
    >
      {copied ? <Check className="text-copper-text-dim" aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {withText && (copied ? "已复制" : label)}
    </Button>
  );
}

export function CopiedHint({ copied, children }: { copied: boolean; children?: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", copied ? "text-copper-text" : "text-fg-4")} aria-live="polite">
      {copied ? <Check className="size-3.5 text-copper-text-dim" aria-hidden="true" /> : null}
      {copied ? "已复制" : children}
    </span>
  );
}
