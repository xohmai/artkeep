import * as React from "react";

import { cn } from "@/lib/utils";

export type KbdProps = React.ComponentPropsWithoutRef<"span">;

const Kbd = React.forwardRef<HTMLSpanElement, KbdProps>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      data-slot="kbd"
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line-2 bg-ink-800 px-1 font-sans text-[11px] font-medium text-fg-3",
        className,
      )}
      {...props}
    />
  ),
);
Kbd.displayName = "Kbd";

export { Kbd };
