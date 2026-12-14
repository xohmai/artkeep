import { cn } from "@/lib/utils";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
}

export function Switch({ checked, onChange, disabled, id, "aria-label": ariaLabel, className }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-copper-300/70 bg-copper-300" : "border-line-2 bg-ink-650",
        className,
      )}
    >
      <span
        className={cn(
          "absolute left-[2px] size-[14px] rounded-full transition-transform duration-200 ease-brand",
          checked ? "translate-x-4 bg-ink-text" : "translate-x-0 bg-fg-2",
        )}
      />
    </button>
  );
}
