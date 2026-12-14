import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { TagChip } from "@/components/bits";
import { inputClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface TagSuggestion {
  name: string;
  count: number;
}

interface TagsInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** 已经用过的标签，用来给出建议 */
  suggestions?: TagSuggestion[];
  id?: string;
  max?: number;
}

const KEY_ADD = new Set(["Enter", ",", "，"]);

/** 标签输入：回车或逗号添加，退格删除最后一个，下面给出已有标签的建议。 */
export function TagsInput({ value, onChange, suggestions = [], id, max = 8 }: TagsInputProps) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const add = (raw: string) => {
    const tag = raw.trim().replace(/^#/, "").slice(0, 20);
    if (!tag) return;
    if (value.some((item) => item.toLowerCase() === tag.toLowerCase())) {
      setDraft("");
      return;
    }
    if (value.length >= max) return;
    onChange([...value, tag]);
    setDraft("");
  };

  const matches = useMemo(() => {
    const keyword = draft.trim().toLowerCase();
    return suggestions.filter((item) => !value.includes(item.name) && (keyword === "" || item.name.toLowerCase().includes(keyword))).slice(0, 6);
  }, [suggestions, value, draft]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (KEY_ADD.has(event.key)) {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    } else if (event.key === "Escape") {
      inputRef.current?.blur();
    }
  };

  return (
    <div className="relative">
      <div className={cn(inputClass, "flex h-auto min-h-9 cursor-text flex-wrap items-center gap-1.5 py-1.5 pr-3")} onClick={() => inputRef.current?.focus()}>
        {value.map((tag) => (
          <TagChip key={tag} name={tag} active onRemove={() => onChange(value.filter((item) => item !== tag))} />
        ))}
        <input
          ref={inputRef}
          id={id}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={value.length === 0 ? "输入后按回车添加，比如：财务、季度" : ""}
          className="h-6 min-w-[8rem] flex-1 rounded-sm bg-transparent text-sm outline-none placeholder:text-fg-4"
          aria-label="添加标签"
        />
      </div>
      {focused && matches.length > 0 && (
        <ul className="absolute top-full right-0 left-0 z-20 mt-1 animate-pop-in rounded-lg border border-border bg-popover p-1 shadow-pop" role="listbox" aria-label="标签建议">
          {matches.map((item) => (
            <li key={item.name}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => add(item.name)}
                className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-[13px] outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
              >
                {item.name}
                <span className="text-xs text-fg-4 tnum">用过 {item.count} 次</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
