import { useEffect, useMemo, useRef } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpDown,
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  CloudUpload,
  Eye,
  FolderOpen,
  LayoutGrid,
  List,
  SearchX,
  Shield,
  Table2,
  Terminal,
  User,
} from "lucide-react";
import { activeFilterCount, RANGE_LABEL, SORT_LABEL, VISIBILITY_LABEL, type LibrarySearch } from "@/lib/library-search";
import { LINKS } from "@/lib/links";
import type { TimeRange, SortField, Visibility } from "@/lib/types";
import { FILE_KINDS } from "@/lib/file-kind";
import { PAGE_SIZE, useLibrary, useLibraryMeta } from "@/api/queries";
import { useCurrentUser } from "@/lib/session";
import { FilterBar, FilterMenu } from "@/components/filter-menu";
import { EmptyState } from "@/components/empty-state";
import { useDocumentTitle } from "@/lib/use-document-title";
import { CodeBlock, InlineCode } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { ArtifactCard } from "./artifact-card";
import { ArtifactTable, LibrarySkeleton } from "./artifact-table";
import { cn } from "@/lib/utils";

export interface LibraryPageProps {
  search: LibrarySearch;
  onChange: (patch: Partial<LibrarySearch>) => void;
}

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";

function ViewToggle({ view, onChange }: { view: "grid" | "list"; onChange: (view: "grid" | "list") => void }) {
  const options = [
    { id: "grid", Icon: LayoutGrid, label: "网格" },
    { id: "list", Icon: List, label: "列表" },
  ] as const;
  return (
    <div role="group" aria-label="视图方式" className="inline-flex h-8 items-center rounded-full border border-line bg-ink-950/40 p-0.5">
      {options.map(({ id, Icon, label }) => {
        const active = view === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            aria-label={`${label}视图`}
            title={`${label}视图`}
            onClick={() => onChange(id)}
            className={cn(
              "grid size-7 place-items-center rounded-full outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60",
              active ? "bg-ink-600 text-foreground" : "text-fg-3 hover:text-fg-2",
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/** 列表末尾：滚动到附近时自动取下一页 */
function LoadSentinel({ hasNext, isFetching, load }: { hasNext: boolean; isFetching: boolean; load: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasNext) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNext, load]);
  return (
    <div ref={ref} aria-hidden="true">
      {hasNext && isFetching && <p className="py-8 text-center text-xs text-fg-4">正在加载…</p>}
    </div>
  );
}

export function LibraryPage({ search, onChange }: LibraryPageProps) {
  const me = useCurrentUser();
  const isAdmin = me?.role === "admin";
  const includeAll = isAdmin && Boolean(search.all);
  const meta = useLibraryMeta(includeAll);
  const query = useLibrary(isAdmin ? search : { ...search, all: undefined });
  useDocumentTitle("工件库");
  const pages = query.data?.pages;
  const items = useMemo(() => pages?.flatMap((page) => page.items) ?? [], [pages]);
  const total = pages?.[0]?.total ?? 0;
  const facets = pages?.[0]?.facets;
  const view = search.view ?? "grid";
  const filterCount = activeFilterCount(search);
  const filtered = Boolean(search.q) || filterCount > 0;

  const projectOptions = (facets?.projects ?? []).map((project) => ({
    value: project.id ?? "none",
    label: project.name,
    count: project.count,
  }));
  const creatorOptions = (facets?.creators ?? []).map((creator) => ({
    value: creator.id,
    label: creator.name,
    count: creator.count,
  }));
  const kindOptions = (facets?.kinds ?? []).map((kind) => ({
    value: kind.kind,
    label: FILE_KINDS[kind.kind].label,
    count: kind.count,
  }));
  const visibilityOptions = (Object.keys(VISIBILITY_LABEL) as Visibility[]).map((value) => ({ value, label: VISIBILITY_LABEL[value] }));
  const rangeOptions = (Object.keys(RANGE_LABEL) as TimeRange[]).map((value) => ({ value, label: RANGE_LABEL[value] }));
  const sortOptions = (Object.keys(SORT_LABEL) as SortField[]).map((value) => ({ value, label: SORT_LABEL[value] }));

  const stats = meta.data?.stats;
  const clearAll = () => onChange({ q: undefined, project: undefined, creator: undefined, kinds: undefined, visibility: undefined, range: undefined });

  return (
    <main className="mx-auto w-full max-w-[1480px] px-4 pb-20 lg:px-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-8 pb-5 lg:pt-10">
        <div className="min-w-0">
          <h1 className="font-serif text-[28px] leading-tight font-semibold text-foreground">工件库</h1>
          <p className="mt-1.5 text-[13px] text-fg-3 tnum">
            {filtered ? (
              <>
                找到 <span className="font-medium text-fg-2">{total}</span> 个工件
              </>
            ) : stats ? (
              <>
                共 <span className="font-medium text-fg-2">{stats.artifacts}</span> 个工件 · {stats.versions} 个版本 · {stats.projects} 个项目
                {includeAll && <span className="ml-2 text-copper-text">（含其他成员的私密工件）</span>}
              </>
            ) : (
              "正在清点…"
            )}
          </p>
        </div>
        <ViewToggle view={view} onChange={(next) => onChange({ view: next })} />
      </header>

      {/* 筛选栏：吸在顶栏下面 */}
      <div className="sticky top-14 z-30 -mx-4 mb-6 border-y border-line bg-ink-900/92 px-4 py-2.5 backdrop-blur-xl lg:-mx-6 lg:px-6">
        <FilterBar onClear={filterCount > 0 ? () => onChange({ project: undefined, creator: undefined, kinds: undefined, visibility: undefined, range: undefined }) : undefined}>
          {search.q && (
            <span className="inline-flex h-8 max-w-[15rem] items-center gap-1.5 rounded-full border border-copper-line bg-copper-wash pr-1.5 pl-3 text-[13px] text-copper-text-bright">
              <span className="truncate">“{search.q}”</span>
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => onChange({ q: undefined })}
                className="grid size-[18px] place-items-center rounded-full outline-none hover:bg-copper-wash-2 focus-visible:ring-2 focus-visible:ring-ring"
              >
                ×
              </button>
            </span>
          )}
          <FilterMenu
            label="项目"
            icon={FolderOpen}
            options={projectOptions}
            value={search.project}
            onChange={(value) => onChange({ project: typeof value === "string" ? value : undefined })}
          />
          <FilterMenu
            label="创建者"
            icon={User}
            options={creatorOptions}
            value={search.creator}
            onChange={(value) => onChange({ creator: typeof value === "string" ? value : undefined })}
          />
          <FilterMenu
            label="格式"
            icon={Table2}
            options={kindOptions}
            value={search.kinds ? search.kinds.split(",") : undefined}
            onChange={(value) => onChange({ kinds: Array.isArray(value) ? value.join(",") : undefined })}
            multiple
          />
          <FilterMenu
            label="可见范围"
            icon={Eye}
            options={visibilityOptions}
            value={search.visibility}
            onChange={(value) => onChange({ visibility: (typeof value === "string" ? value : undefined) as Visibility | undefined })}
          />
          <FilterMenu
            label="时间"
            icon={CalendarClock}
            options={rangeOptions}
            value={search.range}
            onChange={(value) => onChange({ range: (typeof value === "string" ? value : undefined) as TimeRange | undefined })}
          />
          {isAdmin && (
            <button
              type="button"
              aria-pressed={includeAll}
              onClick={() => onChange({ all: includeAll ? undefined : true })}
              title="默认只显示自己的和团队开放的工件；开启后可查看所有成员的私密工件"
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/60",
                includeAll
                  ? "border-copper-line bg-copper-wash text-copper-text-bright"
                  : "border-line bg-ink-950/35 text-fg-3 hover:border-line-3 hover:text-fg-2",
              )}
            >
              <Shield className="size-3.5" aria-hidden="true" />
              含他人私密
            </button>
          )}
          <FilterMenu
            label="排序"
            icon={ArrowUpDown}
            options={sortOptions}
            value={search.sort}
            onChange={(value) => onChange({ sort: (typeof value === "string" ? value : undefined) as SortField | undefined })}
            align="end"
            allLabel=""
            className="ml-auto"
          />
        </FilterBar>
      </div>

      {query.isPending ? (
        <LibrarySkeleton view={view} />
      ) : query.isError ? (
        <div className="rounded-lg border border-line bg-card shadow-card">
          <EmptyState
            icon={CircleAlert}
            title="工件库加载失败"
            description={query.error.message || "请稍后再试"}
            actions={<Button onClick={() => void query.refetch()}>重试</Button>}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-line bg-card shadow-card">
          {filtered ? (
            <EmptyState
              icon={SearchX}
              title="没有找到匹配的工件"
              description={
                <>
                  换个关键词试试，搜索会匹配标题、描述、标签和 ID。
                  {filterCount > 0 && "也可能是筛选条件太窄了。"}
                </>
              }
              actions={
                <Button variant="outline" onClick={clearAll}>
                  清除搜索和筛选
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={CloudUpload}
              title="库里还没有工件"
              description="把文件拖进这个页面，或者让 agent 在项目目录里运行一条命令。发布后会生成带版本的工件。"
            >
              <CodeBlock code={'artkeep publish report.pdf --title "第一份工件"'} lang="shell" />
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <Link to="/publish" className={buttonVariants()}>
                  上传文件
                </Link>
                <a
                  href={LINKS.cliGuide}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "outline" })}
                >
                  CLI 与 MCP 指南
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </EmptyState>
          )}
        </div>
      ) : view === "grid" ? (
        <div className={GRID}>
          {items.map((item) => (
            <ArtifactCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <ArtifactTable items={items} />
      )}

      <LoadSentinel
        hasNext={Boolean(query.hasNextPage)}
        isFetching={query.isFetchingNextPage}
        load={() => void query.fetchNextPage()}
      />

      {!query.isPending && !query.hasNextPage && total > PAGE_SIZE && (
        <p className="py-8 text-center text-xs text-fg-4 tnum">已显示全部 {total} 个工件</p>
      )}

      {!filtered && !query.isPending && items.length > 0 && (
        <section className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-dashed border-line-2 px-4 py-3.5 text-[13px] text-fg-3">
          <Terminal className="size-4 shrink-0 text-copper-text-dim" aria-hidden="true" />
          <span>
            不用打开这个页面也能发布：agent 在项目目录里运行{" "}
            <InlineCode>artkeep publish &lt;文件&gt; --title "标题"</InlineCode>
          </span>
          <div className="ml-auto flex items-center gap-1">
            <a
              href={LINKS.cliGuide}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-fg-3 hover:text-foreground")}
            >
              配置指南
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
            <CopyButton value={'artkeep publish <文件> --title "标题"'} withText variant="ghost" />
          </div>
        </section>
      )}
    </main>
  );
}
