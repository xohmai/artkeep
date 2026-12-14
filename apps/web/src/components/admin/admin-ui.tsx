/* 管理后台几个页面共用的小件：页头、分区卡片、表格容器、加载骨架。 */

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useDocumentTitle } from "@/lib/use-document-title";
import { cn } from "@/lib/utils";
import { ADMIN_LABEL, type AdminNavItem } from "./admin-layout";

interface AdminPageHeaderProps {
  section: AdminNavItem["to"];
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

export function AdminPageHeader({ section, title, description, actions }: AdminPageHeaderProps) {
  useDocumentTitle(`${title} · 管理后台`);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-mono text-xs tracking-[0.12em] text-copper-text-dim">
          管理后台
          <span className="text-fg-4" aria-hidden="true">
            /
          </span>
          <span className="font-sans tracking-normal text-fg-3">{ADMIN_LABEL[section]}</span>
        </p>
        <h1 className="mt-1.5 font-serif text-[26px] leading-tight font-semibold text-foreground">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[13px] leading-6 text-fg-3">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

interface PanelProps {
  title: ReactNode;
  description?: ReactNode;
  /** 标题行右侧的开关或按钮 */
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** 一块设置或一组内容的卡片 */
export function Panel({ title, description, actions, children, className }: PanelProps) {
  return (
    <section className={cn("rounded-xl border border-line bg-card p-5 shadow-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[15px] leading-6 font-medium text-foreground">{title}</h2>
          {description && <p className="mt-1 max-w-2xl text-[13px] leading-6 text-fg-3">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

export function TableCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-lg border border-line bg-card shadow-card", className)}>{children}</div>;
}

/** 页面代码还在下载时先摆出页头和几行骨架，切到后台的标签时不会闪成空白 */
export function AdminPageSkeleton({ section = "/admin/members" }: { section?: AdminNavItem["to"] }) {
  return (
    <div>
      <div className="mb-6">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-7 w-32" />
      </div>
      <TableCard>
        <RowSkeleton rows={6} leading={section === "/admin/members" ? "avatar" : "line"} />
      </TableCard>
    </div>
  );
}

export function RowSkeleton({ rows = 5, leading = "line" }: { rows?: number; leading?: "line" | "avatar" }) {
  return (
    <div className="space-y-0">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-t border-line px-4 py-3.5 first:border-t-0">
          {leading === "avatar" ? <Skeleton className="size-8 rounded-full" /> : <Skeleton className="h-3.5 w-40" />}
          {leading === "avatar" && <Skeleton className="h-3.5 w-32" />}
          <Skeleton className="ml-auto h-5 w-14 rounded-full" />
          <Skeleton className="hidden h-3 w-20 sm:block" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}
