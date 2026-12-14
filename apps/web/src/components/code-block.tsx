import { type ReactNode } from "react";
import { langOf, tokenizeLines, tokenClass } from "@/lib/highlight";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/utils";

/** 带复制按钮的代码块，用于 CLI 命令、片段等短内容。 */
export function CodeBlock({
  code,
  lang,
  className,
  copyLabel = "复制",
  size = "default",
}: {
  code: string;
  lang?: string;
  className?: string;
  copyLabel?: string;
  size?: "sm" | "default";
}) {
  const lines = tokenizeLines(code, lang ? langOf(`x.${lang}`) : "text");
  return (
    <div className={cn("group/code relative overflow-hidden rounded-md border border-line bg-ink-950/60", className)}>
      <pre
        className={cn("overflow-x-auto py-2.5 pr-20 pl-3.5 font-mono leading-relaxed text-fg-2", size === "sm" ? "text-xs" : "text-[13px]")}
      >
        <code>
          {lines.map((line, i) => (
            <span key={i} className="block min-h-[1.625em]">
              {line.length === 0
                ? " "
                : line.map((token, j) => (
                    <span key={j} className={tokenClass(token.type)}>
                      {token.text}
                    </span>
                  ))}
            </span>
          ))}
        </code>
      </pre>
      <CopyButton value={code} label={copyLabel} className="absolute top-1.5 right-1.5 bg-popover/80 opacity-0 transition-opacity group-hover/code:opacity-100 focus-visible:opacity-100" />
    </div>
  );
}

/** 行内代码 */
export function InlineCode({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <code className={cn("rounded-[5px] border border-line bg-ink-950/60 px-1.5 py-px font-mono text-[0.86em] text-copper-text-bright", className)}>
      {children}
    </code>
  );
}

export function KbdPair({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line-2 bg-ink-800 px-1 font-sans text-[11px] font-medium text-fg-3"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
