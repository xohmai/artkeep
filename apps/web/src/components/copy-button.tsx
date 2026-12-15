import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function fallbackCopy(text: string, anchor?: HTMLElement | null): boolean {
  // 放在当前激活的弹窗容器里：Radix Dialog 会把弹窗外锁住，挂到 document.body 会拿不到焦点导致 execCommand("copy") 静默失败
  const ref = anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const container = ref?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"], dialog') ?? document.body;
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

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    container.removeChild(area);
    previousFocus?.focus({ preventScroll: true });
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
