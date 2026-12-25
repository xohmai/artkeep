/* 操作记录：谁在何时发布、删除、分享，以及成员、密钥和设置的改动。 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  KeyRound,
  Layers,
  Link2,
  Link2Off,
  LogIn,
  Pencil,
  ScrollText,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { AuditAction, AuditCategory, AuditEntry } from "@/lib/types";
import { useAudit, useMembers, type AuditFilters } from "@/api/queries";
import { UserAvatar } from "@/components/bits";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AUDIT_CATEGORIES, AUDIT_CATEGORY_LABEL } from "@/lib/audit";
import { cn } from "@/lib/utils";
import { AdminPageHeader, RowSkeleton, TableCard } from "./admin-ui";

type Tone = "copper" | "danger" | "info" | "muted";

const ACTION_META: Record<AuditAction, { verb: string; icon: LucideIcon; tone: Tone }> = {
  publish: { verb: "发布", icon: Upload, tone: "copper" },
  append: { verb: "追加版本", icon: Layers, tone: "copper" },
  update: { verb: "编辑", icon: Pencil, tone: "copper" },
  delete: { verb: "删除", icon: Trash2, tone: "danger" },
  share: { verb: "分享", icon: Link2, tone: "info" },
  unshare: { verb: "撤回分享", icon: Link2Off, tone: "info" },
  visibility: { verb: "可见范围", icon: Eye, tone: "info" },
  login: { verb: "登录", icon: LogIn, tone: "muted" },
  member: { verb: "成员", icon: UserCog, tone: "muted" },
  key: { verb: "API 密钥", icon: KeyRound, tone: "muted" },
  settings: { verb: "设置", icon: SlidersHorizontal, tone: "muted" },
};

const TONE: Record<Tone, string> = {
  copper: "border-copper-line/60 bg-copper-wash text-copper-text",
  danger: "border-danger/25 bg-danger/10 text-danger",
  info: "border-info/25 bg-info/10 text-info",
  muted: "border-line-2 bg-ink-950/40 text-fg-3",
};

/** 这些操作的对象是工件，标题可以点进去 */
const TARGETS_ARTIFACT = new Set<AuditAction>(["publish", "append", "update", "delete", "share", "unshare", "visibility"]);

const DAY = 86_400_000;

function dayKey(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((today - dayKey(timestamp)) / DAY);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  return `${date.getFullYear() !== now.getFullYear() ? `${date.getFullYear()} 年 ` : ""}${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function timeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

type Row = { kind: "day"; at: number } | { kind: "entry"; entry: AuditEntry };

export function AuditPage() {
  const members = useMembers();
  const [category, setCategory] = useState<AuditCategory | undefined>(undefined);
  const [userId, setUserId] = useState("all");
  const [q, setQ] = useState("");
  const [keyword, setKeyword] = useState("");

  // 停下来 220 毫秒再去查，别每敲一个字发一次请求
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [q]);

  const filters: AuditFilters = useMemo(
    () => ({ category, userId: userId === "all" ? undefined : userId, q: keyword || undefined }),
    [category, userId, keyword],
  );
  const query = useAudit(filters);

  const names = useMemo(() => new Map((members.data ?? []).map((member) => [member.id, member.name])), [members.data]);

  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const total = query.data?.pages[0]?.total ?? 0;
  const counts = query.data?.pages[0]?.counts;

  const rows = useMemo(() => {
    const out: Row[] = [];
    let lastDay = 0;
    for (const entry of items) {
      const day = dayKey(entry.at);
      if (day !== lastDay) {
        out.push({ kind: "day", at: entry.at });
        lastDay = day;
      }
      out.push({ kind: "entry", entry });
    }
    return out;
  }, [items]);

  const sentinel = useRef<HTMLDivElement>(null);
  const hasNext = query.hasNextPage && !query.isFetchingNextPage;

  // 滚到底部自动取下一页
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNext) return;
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) void query.fetchNextPage();
      },
      { rootMargin: "240px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNext, items.length]);

  const clearFilters = () => {
    setCategory(undefined);
    setUserId("all");
    setQ("");
  };
  const filtered = category !== undefined || userId !== "all" || keyword !== "";

  return (
    <div>
      <AdminPageHeader
        section="/admin/audit"
        title="操作记录"
        description="谁在何时发布、删除、分享，以及成员、API 密钥和系统设置的改动。"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜工件标题或成员名"
            aria-label="搜索操作记录"
            className={cn(inputClass, "pl-9 [&::-webkit-search-cancel-button]:hidden")}
          />
        </div>
        <Select value={userId} onValueChange={setUserId}>
          <SelectTrigger aria-label="按成员筛选" size="sm" className={cn("w-36", userId === "all" && "text-fg-3")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部成员</SelectItem>
            {members.data?.map((member) => (
              <SelectItem key={member.id} value={member.id}>
                {member.name} · {member.handle}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div role="tablist" aria-label="按类型筛选" className="mb-4 flex gap-1 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[undefined, ...AUDIT_CATEGORIES].map((option) => {
          const active = category === option;
          const count = option === undefined ? Object.values(counts ?? {}).reduce((sum, n) => sum + n, 0) : counts?.[option];
          return (
            <button
              key={option ?? "all"}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(option)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                active ? "bg-accent font-medium text-foreground" : "text-fg-3 hover:bg-accent/60 hover:text-fg-2",
              )}
            >
              {option === undefined ? "全部" : AUDIT_CATEGORY_LABEL[option]}
              {count !== undefined && <span className="tnum text-xs text-fg-4">{count}</span>}
            </button>
          );
        })}
      </div>

      {query.isPending ? (
        <TableCard>
          <RowSkeleton rows={8} />
        </TableCard>
      ) : query.isError ? (
        <TableCard>
          <EmptyState
            compact
            icon={ScrollText}
            title="操作记录没有加载出来"
            description="稍后再试一次。"
            actions={
              <Button variant="outline" onClick={() => void query.refetch()}>
                重试
              </Button>
            }
          />
        </TableCard>
      ) : items.length === 0 ? (
        <TableCard>
          <EmptyState
            compact
            icon={ScrollText}
            title={filtered ? "没有匹配的记录" : "还没有操作记录"}
            description={filtered ? "换个关键词，或者把筛选放宽。" : "发布、删除、分享，以及成员和设置的改动都会记在这里。"}
            actions={
              filtered ? (
                <Button variant="outline" onClick={clearFilters}>
                  清除筛选
                </Button>
              ) : undefined
            }
          />
        </TableCard>
      ) : (
        <TableCard>
          <ol>
            {rows.map((row) =>
              row.kind === "day" ? (
                <li key={`day-${row.at}`} className="border-t border-line bg-ink-950/40 px-4 py-1.5 text-xs font-medium text-fg-3 first:border-t-0">
                  {dayLabel(row.at)}
                </li>
              ) : (
                <AuditRow key={row.entry.id} entry={row.entry} actor={row.entry.userId ? (names.get(row.entry.userId) ?? "已删除的成员") : "系统"} />
              ),
            )}
          </ol>
          <div ref={sentinel} className="h-1" />
          <div className="border-t border-line px-4 py-3 text-center text-xs text-fg-4 tnum">
            {query.isFetchingNextPage ? "正在加载…" : query.hasNextPage ? `已显示 ${items.length} / ${total} 条` : `共 ${total} 条`}
          </div>
        </TableCard>
      )}
    </div>
  );
}

function AuditRow({ entry, actor }: { entry: AuditEntry; actor: string }) {
  const meta = ACTION_META[entry.action];
  const Icon = meta.icon;
  const targeted = TARGETS_ARTIFACT.has(entry.action);
  const title = targeted ? (
    entry.artifactId ? (
      <Link
        to="/a/$artifactId"
        params={{ artifactId: entry.artifactId }}
        className="rounded font-medium text-foreground outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        「{entry.title}」
      </Link>
    ) : (
      <span className="font-medium text-foreground">「{entry.title}」</span>
    )
  ) : null;

  return (
    <li className="flex gap-3 border-t border-line px-4 py-2.5 transition-colors duration-150 hover:bg-accent/55">
      <span className="w-11 shrink-0 pt-0.5 text-xs text-fg-4 tnum">{timeLabel(entry.at)}</span>
      <span className="hidden w-[7.5rem] shrink-0 items-center gap-2 pt-px text-[13px] text-fg-2 sm:flex">
        {entry.userId ? <UserAvatar name={actor} size="sm" /> : null}
        <span className="truncate">{actor}</span>
      </span>
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border", TONE[meta.tone])} aria-hidden="true">
        <Icon className="size-3.5" strokeWidth={1.75} />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-6">
        {targeted ? (
          <>
            <span className="font-medium text-foreground">{meta.verb}</span> {title}
            <span className="text-fg-3"> · {entry.detail}</span>
          </>
        ) : (
          <span className="text-fg-2">{entry.detail}</span>
        )}
        <span className="text-fg-4 sm:hidden"> · {actor}</span>
      </p>
    </li>
  );
}
