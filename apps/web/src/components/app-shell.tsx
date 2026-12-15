import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BookOpen, ChevronDown, LogOut, Moon, Search, Settings2, Sun, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Brand, GitHubIcon } from "@/components/brand";
import { UserAvatar } from "@/components/bits";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { KbdPair } from "@/components/code-block";
import { setSession, useCurrentUser, useSession } from "@/lib/session";
import { api } from "@/api";
import { LINKS } from "@/lib/links";
import { setTheme, useTheme } from "@/lib/theme";
import { cn, isMac } from "@/lib/utils";

const SEARCH_ID = "global-search";

/** 顶栏里的全局搜索：输入即筛选工件库，条件写进地址栏。 */
function SearchField({ inputRef, onEscape }: { inputRef: RefObject<HTMLInputElement | null>; onEscape?: () => void }) {
  const navigate = useNavigate();
  const q = useSearch({ strict: false, select: (search) => (search as { q?: unknown }).q }) as string | undefined;
  const [value, setValue] = useState(typeof q === "string" ? q : "");
  const timer = useRef<number | undefined>(undefined);

  // 从别处（标签、后退）改变了搜索词时同步进来；正在输入时不打扰
  useEffect(() => {
    if (document.activeElement?.id !== SEARCH_ID) setValue(typeof q === "string" ? q : "");
  }, [q]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const commit = (next: string) => {
    const onLibrary = window.location.pathname === "/";
    void navigate({ to: "/", search: (prev) => ({ ...prev, q: next.trim() || undefined }), replace: onLibrary });
  };

  const update = (next: string) => {
    setValue(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit(next), 220);
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
      <input
        ref={inputRef}
        id={SEARCH_ID}
        type="search"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="搜索标题、标签或 ID"
        aria-label="搜索工件"
        value={value}
        onChange={(event) => update(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            window.clearTimeout(timer.current);
            commit(value);
          } else if (event.key === "Escape") {
            if (value) update("");
            else onEscape?.();
          }
        }}
        className="h-9 w-full rounded-md border border-line bg-ink-950/40 pr-20 pl-9 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-fg-4 focus:border-copper-line focus:ring-2 focus:ring-ring/35 [&::-webkit-search-cancel-button]:hidden"
      />
      <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
        {value ? (
          <button
            type="button"
            aria-label="清除搜索"
            className="grid size-6 place-items-center rounded-md text-fg-3 outline-none transition-colors hover:bg-accent hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
            onClick={() => update("")}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <span className="hidden items-center sm:flex">
            <KbdPair keys={[isMac ? "⌘" : "Ctrl", "K"]} />
          </span>
        )}
      </div>
    </div>
  );
}

function UserMenu() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const theme = useTheme();
  if (!user) return null;

  // 服务端确认退出之后才清掉本地的登录状态；请求没发出去就留在原处
  const logout = async () => {
    try {
      await api.logout();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "退出没有成功，请稍后再试");
      return;
    }
    setSession(null);
    queryClient.clear();
    void navigate({ to: "/login" });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-full border border-transparent py-0.5 pr-2 pl-0.5 text-[13px] text-fg-2 outline-none transition-colors hover:border-line hover:text-foreground focus-visible:border-line focus-visible:ring-2 focus-visible:ring-ring/60 data-[state=open]:border-line data-[state=open]:text-foreground",
          )}
          aria-label="账号菜单"
        >
          <UserAvatar name={user.name} />
          <span className="hidden max-w-24 truncate sm:inline">{user.name}</span>
          <ChevronDown className="size-3.5 text-fg-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="py-2">
          <span className="block text-[13px] font-medium text-fg-2">{user.name}</span>
          <span className="mt-0.5 block font-mono text-[11px] tracking-normal text-fg-4">
            {user.handle} · {user.role === "admin" ? "管理员" : "成员"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.role === "admin" && (
          <>
            <DropdownMenuItem onSelect={() => void navigate({ to: "/admin/members" })}>
              <Settings2 />
              管理后台
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuRadioGroup value={theme} onValueChange={(value: string) => setTheme(value === "light" ? "light" : "dark")}>
          <DropdownMenuLabel className="pt-1 pb-1 tracking-[0.08em]">外观</DropdownMenuLabel>
          <DropdownMenuRadioItem value="dark">
            <Moon />
            深色
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <Sun />
            浅色
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={LINKS.website} target="_blank" rel="noopener noreferrer">
            <BookOpen />
            使用指南
            <ArrowUpRight className="ml-auto size-3.5! text-fg-4!" aria-hidden="true" />
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={LINKS.repo} target="_blank" rel="noopener noreferrer">
            <GitHubIcon />
            GitHub
            <ArrowUpRight className="ml-auto size-3.5! text-fg-4!" aria-hidden="true" />
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void logout()}>
          <LogOut />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 登录后的外壳：顶栏加内容区。 */
export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSession();
  // 桌面和手机各有一个搜索框，窄屏那个平时不渲染，所以要分开持有
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const [mobileSearch, setMobileSearch] = useState(false);

  // 登录态没了（会话过期，或者被管理员停用）：回到登录页，登录后再回到这里。
  // 上一个人的数据也从缓存里清掉
  useEffect(() => {
    if (session.status !== "signed-out") return;
    queryClient.clear();
    const next = window.location.pathname + window.location.search;
    void navigate({ to: "/login", search: { next: next.startsWith("/login") ? undefined : next }, replace: true });
  }, [session.status, navigate, queryClient]);

  const focusSearch = useCallback(() => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      desktopSearchRef.current?.focus();
      desktopSearchRef.current?.select();
      return;
    }
    setMobileSearch(true);
    window.setTimeout(() => {
      mobileSearchRef.current?.focus();
      mobileSearchRef.current?.select();
    }, 30);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable));
      const isSearchShortcut =
        (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey);
      if (!isSearchShortcut) return;
      // 弹窗打开时让弹窗自己处理按键
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      focusSearch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusSearch]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 h-14 shrink-0 border-b border-line bg-ink-900/85 backdrop-blur-xl">
        <div className="flex h-full items-center gap-3 px-4 lg:px-6">
          <Link to="/" aria-label="Artkeep 工件库" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
            <Brand />
          </Link>

          <div className="mx-auto hidden w-full max-w-xl md:block">
            <SearchField inputRef={desktopSearchRef} />
          </div>

          <button
            type="button"
            aria-label="搜索"
            aria-expanded={mobileSearch}
            className={cn(
              "grid size-9 place-items-center rounded-md text-fg-2 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 md:hidden",
              mobileSearch && "bg-accent text-foreground",
            )}
            onClick={() => {
              if (mobileSearch) setMobileSearch(false);
              else focusSearch();
            }}
          >
            <Search className="size-[18px]" aria-hidden="true" />
          </button>

          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <Link to="/publish" className={buttonVariants({ size: "sm" })}>
              <Upload aria-hidden="true" />
              <span className="hidden sm:inline">上传</span>
            </Link>
            <UserMenu />
          </div>
        </div>
        {/* 手机上的搜索：盖在顶栏上，高度不变，右边留一个「取消」退出 */}
        {mobileSearch && (
          <div className="absolute inset-0 flex animate-fade-in items-center gap-1 bg-ink-900 px-3 md:hidden">
            <div className="min-w-0 flex-1">
              <SearchField
                inputRef={mobileSearchRef}
                onEscape={() => {
                  setMobileSearch(false);
                  mobileSearchRef.current?.blur();
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileSearch(false);
                mobileSearchRef.current?.blur();
              }}
              className="shrink-0 rounded-md px-2.5 py-1.5 text-[13px] text-fg-2 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              取消
            </button>
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
