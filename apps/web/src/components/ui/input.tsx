import * as React from "react";

import { cn } from "@/lib/utils";

/** 输入框基础样式，供 Input、Select 触发器、Combobox 等复用 */
const inputClass =
  "flex h-9 w-full min-w-0 rounded-md border border-input bg-ink-950/40 px-3 text-sm text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-fg-4 focus-visible:border-copper-line focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger/70 aria-invalid:ring-2 aria-invalid:ring-danger/30";

export type InputProps = React.ComponentPropsWithoutRef<"input">;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      data-slot="input"
      className={cn(inputClass, className)}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export { Input, inputClass };
