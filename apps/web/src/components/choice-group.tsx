import { cn } from "@/lib/utils";

export interface Choice<T> {
  value: T;
  label: string;
}

interface ChoiceGroupProps<T> {
  options: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 选中项用铜琥珀色填充（页面里只有一个主操作时用），默认用中性的抬升样式 */
  tone?: "neutral" | "copper";
  size?: "default" | "sm";
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** 单选的分段按钮。 */
export function ChoiceGroup<T>({
  options,
  value,
  onChange,
  tone = "neutral",
  size = "default",
  disabled = false,
  className,
  "aria-label": ariaLabel,
}: ChoiceGroupProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full rounded-lg border border-line bg-ink-950/40 p-0.5",
        size === "sm" && "rounded-[7px]",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "truncate rounded-[5px] whitespace-nowrap outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50",
              size === "sm" ? "h-[26px] px-2.5 text-xs" : "h-8 rounded-md px-3 text-[13px]",
              active
                ? tone === "copper"
                  ? "bg-copper-300 font-medium text-ink-text"
                  : "bg-ink-600 font-medium text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                : "text-fg-3 hover:text-fg-2",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
