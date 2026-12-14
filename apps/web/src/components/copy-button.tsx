import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // 非安全上下文或权限被拒时退回老办法
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } finally {
      document.body.removeChild(area);
    }
  }
}

export function useCopy(resetAfter = 1600) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), resetAfter);
    return () => window.clearTimeout(timer);
  }, [copied, resetAfter]);
  const copy = async (text: string, onCopied?: () => void) => {
    await writeClipboard(text);
    setCopied(true);
    onCopied?.();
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
        void copy(value, onCopied);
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
