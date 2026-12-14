/* 管理后台的外壳：只有管理员能进；桌面是左侧子导航，手机是顶部一排标签。 */

import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Lock, ScrollText, SlidersHorizontal, Users, type LucideIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { cn } from "@/lib/utils";

export interface AdminNavItem {
  to: "/admin/members" | "/admin/keys" | "/admin/audit" | "/admin/settings";
  label: string;
  icon: LucideIcon;
}

export const ADMIN_NAV: AdminNavItem[] = [
  { to: "/admin/members", label: "成员", icon: Users },
  { to: "/admin/keys", label: "API 密钥", icon: KeyRound },
  { to: "/admin/audit", label: "操作记录", icon: ScrollText },
  { to: "/admin/settings", label: "系统设置", icon: SlidersHorizontal },
];

export const ADMIN_LABEL: Record<AdminNavItem["to"], string> = {
  "/admin/members": "成员",
  "/admin/keys": "API 密钥",
  "/admin/audit": "操作记录",
  "/admin/settings": "系统设置",
};

export function AdminLayout() {
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <div className="keep-scrollbar mx-auto flex w-full max-w-[1240px] flex-1 gap-10 px-4 pb-16 lg:px-6 lg:pt-8">
      {/* 宽屏：左侧子导航。它连间距要占掉 236px，窗口不够宽时会把内容挤得太窄，所以到 lg 才显示 */}
      <aside className="sticky top-20 hidden w-[196px] shrink-0 self-start lg:block">
        <Link
          to="/"
          className="inline-flex h-8 items-center gap-1.5 rounded-md text-[13px] text-fg-3 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          回工件库
        </Link>
        <p className="mt-6 text-xs font-medium tracking-[0.08em] text-fg-3 select-none">管理后台</p>
        <ul className="mt-2 flex flex-col gap-0.5">
          {ADMIN_NAV.map((item) => {
            const active = pathname.startsWith(item.to);
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 [&_svg]:size-4 [&_svg]:shrink-0",
                    active
                      ? "bg-accent font-medium text-foreground [&_svg]:text-copper-text-dim"
                      : "text-fg-3 hover:bg-accent/60 hover:text-fg-2 [&_svg]:text-fg-4",
                  )}
                >
                  <item.icon strokeWidth={1.75} aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </aside>

      <div className="min-w-0 flex-1">
        {/* 手机和平板：吸顶的一排标签 */}
        <nav
          aria-label="管理后台"
          className="sticky top-14 z-30 -mx-4 mb-5 flex items-center gap-1 overflow-x-auto border-b border-line bg-ink-900/92 px-3 backdrop-blur-xl lg:hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <Link
            to="/"
            aria-label="回工件库"
            className="grid size-9 shrink-0 place-items-center rounded-md text-fg-3 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
          {ADMIN_NAV.map((item) => {
            const active = pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-11 shrink-0 items-center gap-1.5 border-b-2 px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                  active ? "border-copper-300 font-medium text-foreground" : "border-transparent text-fg-3 hover:text-fg-2",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <Outlet />
      </div>
    </div>
  );
}

/** 成员直接敲地址进来时看到的话 */
export function AdminDenied() {
  return (
    <div className="grid flex-1 place-items-center px-6 py-16">
      <EmptyState
        icon={Lock}
        title="这个页面只有管理员能打开"
        description="成员可以发布、查阅、评论和分享；成员、API 密钥和系统设置由管理员管理。"
        actions={
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            回到工件库
          </Link>
        }
      />
    </div>
  );
}
