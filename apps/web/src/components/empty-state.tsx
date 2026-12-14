import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** 标题和说明下面的内容，比如一段命令 */
  children?: ReactNode;
  className?: string;
  compact?: boolean;
}

/** 空状态：没有数据、没有搜索结果、出了错，都用它。 */
export function EmptyState({ icon: Icon, title, description, actions, children, className, compact }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 text-center", compact ? "py-12" : "py-20", className)} role="status">
      {Icon && (
        <div className="mb-5 grid size-14 place-items-center rounded-2xl border border-copper-line bg-copper-wash text-copper-text [&_svg]:size-6">
          <Icon strokeWidth={1.5} aria-hidden="true" />
        </div>
      )}
      <h3 className="font-serif text-xl leading-7 font-semibold text-foreground">{title}</h3>
      {description && <p className="mt-2 max-w-sm text-[13px] leading-6 text-fg-3">{description}</p>}
      {children && <div className="mt-6 w-full max-w-md">{children}</div>}
      {actions && <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}
