import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

interface FilterMenuProps {
  label: string;
  icon?: LucideIcon;
  options: FilterOption[];
  /** 单选时是 string，多选时是 string[]，没有条件时是 undefined */
  value: string | string[] | undefined;
  onChange: (value: string | string[] | undefined) => void;
  multiple?: boolean;
  allLabel?: string;
  align?: "start" | "end";
  className?: string;
}

/** 工具栏里的筛选按钮：一个胶囊，点开是单选或多选列表。 */
export function FilterMenu({ label, icon: Icon, options, value, onChange, multiple, allLabel = "全部", align = "start", className }: FilterMenuProps) {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  const active = values.length > 0;
  const single = !multiple ? (options.find((option) => option.value === values[0])?.label ?? null) : null;
  const display = !active ? label : single ?? `${label} · ${values.length}`;

  const pick = (option: FilterOption) => {
    if (!multiple) return;
    const next = values.includes(option.value) ? values.filter((item) => item !== option.value) : [...values, option.value];
    onChange(next.length ? next : undefined);
  };

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${label}筛选${active ? `，已选 ${values.length} 项` : ""}`}
          data-active={active ? "" : undefined}
          className={cn(
            "inline-flex h-8 max-w-[15rem] items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60",
            active ? "border-copper-line bg-copper-wash text-copper-text-bright" : "border-line text-fg-2 hover:border-line-3 hover:text-foreground",
            active && "pr-1.5",
            className,
          )}
        >
          {Icon && <Icon className="size-3.5 text-fg-3" aria-hidden="true" />}
          <span className="truncate">{display}</span>
          {active ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label={`清除${label}筛选`}
              className="grid size-[18px] place-items-center rounded-full hover:bg-copper-wash-2"
              onClick={(event) => {
                event.stopPropagation();
                onChange(undefined);
              }}
            >
              <X className="size-3" aria-hidden="true" />
            </span>
          ) : (
            <svg viewBox="0 0 10 6" className="size-2.5 text-fg-4" aria-hidden="true">
              <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-[13rem] max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto">
        {!multiple && allLabel && (
          <>
            <DropdownMenuRadioGroup value={values[0] ?? ""} onValueChange={(next) => onChange(next || undefined)}>
              <DropdownMenuRadioItem value="">{allLabel}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        {multiple ? (
          options.map((option) => (
            <DropdownMenuCheckboxItem key={option.value} checked={values.includes(option.value)} onCheckedChange={() => pick(option)}>
              <span className="truncate">{option.label}</span>
              {option.count !== undefined && <span className="ml-auto pl-4 font-mono text-[11px] text-fg-4 tnum">{option.count}</span>}
            </DropdownMenuCheckboxItem>
          ))
        ) : (
          <DropdownMenuRadioGroup value={values[0] ?? ""} onValueChange={(next) => onChange(next || undefined)}>
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                <span className="truncate">{option.label}</span>
                {option.count !== undefined && <span className="ml-auto pl-4 font-mono text-[11px] text-fg-4 tnum">{option.count}</span>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface FilterBarProps {
  children: ReactNode;
  onClear?: () => void;
  className?: string;
}

export function FilterBar({ children, onClear, className }: FilterBarProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 md:flex-wrap md:overflow-visible",
        className,
      )}
    >
      {children}
      {onClear && (
        <Button variant="ghost" size="sm" className="h-8 rounded-full px-2.5 text-fg-3 hover:text-foreground" onClick={onClear}>
          清除筛选
        </Button>
      )}
    </div>
  );
}
