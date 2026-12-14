import * as React from "react";

import { cn } from "@/lib/utils";

export type ProgressProps = React.ComponentPropsWithoutRef<"div"> & {
  /** 0–100 的百分比 */
  value?: number;
};

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value = 0, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="progress"
      className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-ink-700", className)}
      {...props}
    >
      <div
        data-slot="progress-indicator"
        className="h-full w-full flex-1 bg-copper-300 transition-transform duration-300 ease-brand"
        style={{ transform: `scaleX(${value / 100})`, transformOrigin: "0 100%" }}
      />
    </div>
  ),
);
Progress.displayName = "Progress";

export { Progress };
