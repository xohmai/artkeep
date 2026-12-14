import { useMemo, useState } from "react";
import { langOf, tokenizeLines, tokenClass } from "@/lib/highlight";
import { Switch } from "@/components/switch";
import { CornerControl } from "./zoom-pill";
import { cn } from "@/lib/utils";

/** 纯文本、代码、JSON：带行号和高亮的阅读视图。 */
export function TextViewer({ text, path }: { text: string; path: string }) {
  const [wrap, setWrap] = useState(false);
  const lang = langOf(path);
  const lines = useMemo(() => tokenizeLines(text, lang), [text, lang]);
  const digits = String(lines.length).length;

  return (
    <div className="relative h-full">
      <div className="h-full overflow-auto py-4 font-mono text-[13px] leading-[1.85]" tabIndex={0} aria-label="文本内容">
        <div className={cn("min-w-max", wrap && "min-w-0")}>
          {lines.map((tokens, i) => (
            <div key={i} className={cn("flex pr-6 hover:bg-paper/[.025]", wrap && "flex-wrap")} data-line={i + 1}>
              <span
                className="sticky left-0 w-14 shrink-0 pr-4 text-right text-fg-4/70 select-none [background:var(--background)]"
                style={{ minWidth: `${Math.max(56, digits * 9 + 28)}px` }}
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <span className={cn("whitespace-pre", wrap && "whitespace-pre-wrap break-all")} style={{ paddingLeft: "12px" }}>
                {tokens.length === 0 ? " " : tokens.map((token, j) => <span key={j} className={tokenClass(token.type)}>{token.text}</span>)}
              </span>
            </div>
          ))}
        </div>
      </div>
      <CornerControl>
        <label className="flex h-7 cursor-pointer items-center gap-2 rounded-full pl-2.5 pr-2 text-xs text-fg-3 hover:text-fg-2">
          自动换行
          <Switch checked={wrap} onChange={setWrap} aria-label="自动换行" />
        </label>
      </CornerControl>
    </div>
  );
}
