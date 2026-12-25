/* 公开分享页：拿到链接的人不用登录就能看，始终是最新版本。需要口令的先对口令；
   链接失效、被撤回或者不存在时，把原因说清楚。 */

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Download,
  ExternalLink,
  FileSearch,
  FolderArchive,
  Hourglass,
  Link2Off,
  LoaderCircle,
  LockKeyhole,
  LogIn,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { ArtifactFile, SharedArtifact } from "@/lib/types";
import { ApiError } from "@/api";
import { usePreviewToken, useShared, type ShareCredential } from "@/api/queries";
import { archiveDownloadKey, downloadArchive, downloadFile, useDownloadProgress } from "@/lib/download";
import { LINKS } from "@/lib/links";
import { openHtmlInNewWindow, previewFileUrl, type ArchiveTarget, type PreviewTarget, type SharedAccess } from "@/lib/content";
import { useSession } from "@/lib/session";
import { basename, cn, dirname, formatBytes, formatExpiry, formatDate, formatRelativeTime } from "@/lib/utils";
import { useDocumentTitle } from "@/lib/use-document-title";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { KindGlyph, KindIcon } from "@/components/kind-icon";
import { SideTitle, UserAvatar, VersionBadge } from "@/components/bits";
import { ChoiceGroup } from "@/components/choice-group";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { canToggleSource, FileViewer, type PreviewMode } from "@/components/viewers/file-viewer";
import { HtmlViewer, ViewerError, ViewerSkeleton } from "@/components/viewers/misc-viewers";

const ROW = "flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/60";

/** 这次访问里拿到的取内容凭证：手机浏览器切走再回来常常会重新加载，有它就不用再输口令。口令本身不存 */
const ACCESS_KEY = (token: string) => `artkeep.share.access.${token}`;

function rememberedAccess(token: string): string | null {
  try {
    return sessionStorage.getItem(ACCESS_KEY(token));
  } catch {
    return null;
  }
}

type Blocker = "revoked" | "expired" | "missing" | "failed";

const BLOCKER: Record<Blocker, { icon: LucideIcon; title: string }> = {
  revoked: { icon: Link2Off, title: "这条链接已被撤回" },
  expired: { icon: Hourglass, title: "这条链接已失效" },
  missing: { icon: FileSearch, title: "这条链接打不开" },
  failed: { icon: TriangleAlert, title: "分享加载失败" },
};

export function SharePage({ token, fullscreen = false, fullscreenPath }: { token: string; fullscreen?: boolean; fullscreenPath?: string }) {
  const [credential, setCredential] = useState<ShareCredential>(() => ({ passphrase: null, accessKey: rememberedAccess(token) }));
  const [attempt, setAttempt] = useState(0);
  const query = useShared(token, credential, attempt);
  const data = query.data;

  const code = query.error instanceof ApiError ? query.error.code : null;
  const needsPassphrase = query.isError && (code === "passphrase_required" || code === "invalid_passphrase");
  // 输完口令、正在验证的这一下，口令框留在原地
  const verifying = attempt > 0 && query.isPending;
  const blocker: Blocker | null =
    query.isError && !needsPassphrase
      ? code === "revoked"
        ? "revoked"
        : code === "expired"
          ? "expired"
          : query.error instanceof ApiError && query.error.status === 404
            ? "missing"
            : "failed"
      : null;

  // 凭证对了就记到这次访问里
  useEffect(() => {
    if (!data) return;
    try {
      sessionStorage.setItem(ACCESS_KEY(token), data.accessKey);
    } catch {
      // 存不了就每次都问
    }
  }, [data, token]);

  useDocumentTitle(data?.artifact.title ?? (blocker ? BLOCKER[blocker].title : needsPassphrase ? "需要口令" : "分享"));

  if (blocker) {
    return (
      <ShareFrame>
        <Blocked blocker={blocker} message={query.error?.message ?? "请稍后再试"} onRetry={() => void query.refetch()} />
      </ShareFrame>
    );
  }
  if (query.isPending && !verifying) return <ShareSkeleton />;
  if (!data) {
    return (
      <ShareFrame>
        <PassphraseGate
          wrong={code === "invalid_passphrase"}
          busy={verifying}
          onSubmit={(value) => {
            setCredential({ passphrase: value, accessKey: null });
            setAttempt((count) => count + 1);
          }}
        />
      </ShareFrame>
    );
  }
  const access = { token, accessKey: data.accessKey };
  if (fullscreen) return <SharedFullscreenView data={data} access={access} filePath={fullscreenPath} />;
  return <SharedView data={data} access={access} />;
}

/** 分享页全屏 HTML 预览：无导航栏，满屏展示沙箱 iframe */
function SharedFullscreenView({ data, access, filePath }: { data: SharedArtifact; access: SharedAccess; filePath?: string }) {
  const version = data.artifact.versions[data.artifact.versions.length - 1];
  const file = version
    ? (filePath ? version.files.find((item) => item.path === filePath) : undefined) ??
      version.files.find((item) => item.path === version.mainPath) ??
      version.files[0]
    : undefined;
  const preview = usePreviewToken({ kind: "shared", access }, file?.kind === "html");

  if (!version || !file || file.kind !== "html") {
    return (
      <ShareFrame>
        <Blocked blocker="missing" message="这个文件无法以全屏网页预览打开。" onRetry={() => undefined} />
      </ShareFrame>
    );
  }
  if (preview.isError) {
    return (
      <div className="h-dvh w-screen bg-ink-950">
        <ViewerError onRetry={() => void preview.refetch()} />
      </div>
    );
  }
  if (preview.isPending || !preview.data) {
    return (
      <div className="h-dvh w-screen bg-ink-950">
        <ViewerSkeleton />
      </div>
    );
  }
  return (
    <div className="h-dvh w-screen overflow-hidden bg-paper-3">
      <HtmlViewer src={previewFileUrl(preview.data.token, file.path)} />
    </div>
  );
}

/** 分享页自己的顶栏：不登录，所以只有品牌、主题和登录入口 */
function ShareFrame({ children }: { children: ReactNode }) {
  const signedIn = useSession().status === "signed-in";
  return (
    <div className="fill-viewport flex flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 lg:px-6">
        {signedIn ? (
          <Link to="/" aria-label="Artkeep 工件库" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
            <Brand />
          </Link>
        ) : (
          <a
            href={LINKS.website}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="了解 Artkeep"
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <Brand />
          </a>
        )}
        <span className="hidden text-xs text-fg-4 md:inline">通过分享链接查看 · 无需登录</span>
        <div className="ml-auto flex items-center gap-1.5">
          <ThemeToggle />
          {signedIn ? (
            <Link to="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
              回到工件库
            </Link>
          ) : (
            <Link to="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <LogIn aria-hidden="true" />
              登录
            </Link>
          )}
        </div>
      </header>
      {children}
    </div>
  );
}

function Blocked({ blocker, message, onRetry }: { blocker: Blocker; message: string; onRetry: () => void }) {
  const meta = BLOCKER[blocker];
  const description =
    blocker === "revoked"
      ? "分享人不再对外分享这个工件。需要的话，请让对方重新发一条链接。"
      : blocker === "expired"
        ? "链接过了有效期。需要的话，请让分享人重新发一条链接。"
        : message;
  return (
    <div className="grid flex-1 place-items-center overflow-auto px-6 py-12">
      <EmptyState icon={meta.icon} title={meta.title} description={description} actions={blocker === "failed" ? <Button onClick={onRetry}>重试</Button> : undefined} />
    </div>
  );
}

function PassphraseGate({ wrong, busy, onSubmit }: { wrong: boolean; busy: boolean; onSubmit: (value: string) => void }) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // 口令不对时选中已输入的内容，直接重输
  useEffect(() => {
    if (wrong) inputRef.current?.select();
  }, [wrong]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || busy) return;
    onSubmit(trimmed);
  };

  return (
    <div className="flex flex-1 items-center justify-center overflow-auto px-6 py-12">
      <div className="w-full max-w-[340px] animate-rise-in">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl border border-copper-line bg-copper-wash text-copper-text">
          <LockKeyhole strokeWidth={1.5} className="size-6" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-center font-serif text-xl leading-7 font-semibold text-foreground">这条链接需要口令</h1>
        <p className="mt-2 text-center text-[13px] leading-6 text-fg-3">向分享人要口令，输入后就能查看。</p>
        <form onSubmit={submit} noValidate className="mt-6 grid gap-3">
          <Input
            ref={inputRef}
            id="share-passphrase"
            autoComplete="off"
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="请输入口令"
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? "share-passphrase-error" : undefined}
            className="h-11 text-center font-mono text-lg tracking-[0.3em]"
          />
          {wrong && (
            <p id="share-passphrase-error" role="alert" className="text-center text-[13px] leading-5 text-danger">
              口令不对，请核对后再试。
            </p>
          )}
          <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy || !value.trim()}>
            {busy ? "验证中…" : "查看"}
          </Button>
        </form>
      </div>
    </div>
  );
}

function SharedView({ data, access }: { data: SharedArtifact; access: SharedAccess }) {
  const artifact = data.artifact;
  const version = artifact.versions[artifact.versions.length - 1];
  const files = useMemo(() => (version ? [...version.files].sort((a, b) => a.path.localeCompare(b.path)) : []), [version]);
  const main = files.find((item) => item.path === version?.mainPath) ?? files[0];
  const [path, setPath] = useState<string | null>(null);
  const [mode, setMode] = useState<PreviewMode>("rendered");
  const file = files.find((item) => item.path === path) ?? main;
  const downloadProgress = useDownloadProgress(file?.id);
  const downloading = downloadProgress !== null;
  const archiveTarget: ArchiveTarget = { kind: "shared", access };
  const archiveBusy = useDownloadProgress(archiveDownloadKey(archiveTarget)) !== null;
  const previewTarget: PreviewTarget = { kind: "shared", access };
  const openUrl = (() => {
    if (file?.kind !== "html" || !version) return null;
    const suffix = file.path !== version.mainPath ? `?f=${encodeURIComponent(file.path)}` : "";
    return `/s/${encodeURIComponent(access.token)}/preview${suffix}`;
  })();
  const activeChip = useRef<HTMLButtonElement>(null);

  useEffect(() => setMode("rendered"), [file?.id]);
  // 手机上文件是一排横向滚动的标签，切到看不见的那个时把它带进来
  const activePath = file?.path;
  useEffect(() => {
    activeChip.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePath]);

  if (!version) {
    return (
      <ShareFrame>
        <Blocked blocker="missing" message="分享的内容已经被删除。" onRetry={() => undefined} />
      </ShareFrame>
    );
  }

  const totalSize = files.reduce((sum, item) => sum + item.size, 0);

  const onDownload = (target: ArtifactFile) => downloadFile(target, access);
  const onDownloadArchive = () => downloadArchive(archiveTarget, { fileCount: files.length });

  return (
    <ShareFrame>
      <header className="shrink-0 border-b border-line px-4 py-3 lg:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-3.5">
          <KindIcon kind={main?.kind ?? "other"} path={version.mainPath} size="lg" showExt className="mt-0.5 hidden sm:inline-grid" />
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 font-serif text-[20px] leading-[1.3] font-semibold text-foreground sm:text-[22px]" title={artifact.title}>
              {artifact.title}
            </h1>
            {artifact.description && <p className="mt-1 line-clamp-2 text-[13px] leading-6 text-fg-2 sm:line-clamp-none">{artifact.description}</p>}
            {/* 每段是一个整体，换行时不会把内容甩到两行 */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-fg-3">
              <span className="inline-flex items-center gap-1.5">
                <VersionBadge n={version.number} size="sm" />
                <span className="text-copper-text">最新版本</span>
              </span>
              <span className="tnum">
                {files.length} 个文件 · {formatBytes(totalSize)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UserAvatar name={data.creatorName} size="sm" className="size-4 text-[9px]" />
                {data.creatorName}
              </span>
              <span className="tnum" title={formatDate(version.createdAt)}>
                {formatRelativeTime(version.createdAt)}更新
              </span>
              {data.expiresAt !== null && <span className="tnum">{formatExpiry(data.expiresAt)}</span>}
            </div>
            {artifact.tags.length > 0 && (
              <div className="mt-2 hidden flex-wrap items-center gap-1.5 sm:flex">
                {artifact.tags.map((tag) => (
                  <span key={tag} className="inline-flex h-6 items-center rounded-full border border-line-2 px-2 text-xs leading-none text-fg-3">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
          {data.allowDownload && files.length > 1 && (
            <div className="flex shrink-0 items-center">
              <Button
                variant="outline"
                size="sm"
                disabled={archiveBusy}
                onClick={onDownloadArchive}
                title={`打包下载全部 ${files.length} 个文件（${formatBytes(totalSize)}）`}
              >
                {archiveBusy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <FolderArchive aria-hidden="true" />}
                <span>{archiveBusy ? "准备中…" : "下载全部 (.zip)"}</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[272px] shrink-0 flex-col border-r border-line lg:flex">
          <SideTitle
            extra={
              <span className="text-xs text-fg-4 tnum">
                {files.length} 个 · {formatBytes(totalSize)}
              </span>
            }
          >
            文件
          </SideTitle>
          <ul className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-3">
            {files.map((item) => {
              const active = item.path === file?.path;
              const dir = dirname(item.path);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setPath(item.path)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      ROW,
                      "group relative",
                      active ? "bg-accent text-foreground" : "text-fg-2 hover:bg-accent/55 hover:text-foreground",
                    )}
                  >
                    {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-copper-300" aria-hidden="true" />}
                    <KindGlyph kind={item.kind} className="size-4" />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" title={item.path}>
                      {dir && <span className="text-fg-4">{dir}/</span>}
                      {basename(item.path)}
                    </span>
                    {item.path === version.mainPath && (
                      <span
                        title="主文件：默认打开的文件"
                        className="shrink-0 rounded-[4px] border border-copper-line bg-copper-wash px-1 font-sans text-[10px] leading-[16px] text-copper-text"
                      >
                        主
                      </span>
                    )}
                    <span className="shrink-0 text-xs text-fg-4 tnum">{formatBytes(item.size)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs leading-5 text-fg-4">
            <span>链接始终指向最新版本</span>
            <a
              href={LINKS.website}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded text-fg-4 outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              Artkeep
            </a>
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* 手机：一排可以左右滑的文件 */}
          {files.length > 1 && (
            <div
              role="tablist"
              aria-label="文件"
              className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-1.5 lg:hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {files.map((item) => {
                const active = item.path === file?.path;
                return (
                  <button
                    key={item.id}
                    ref={active ? activeChip : undefined}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPath(item.path)}
                    className={cn(
                      "inline-flex h-8 max-w-[240px] shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                      active ? "bg-ink-650 font-medium text-foreground" : "text-fg-3 hover:text-fg-2",
                    )}
                  >
                    <KindGlyph kind={item.kind} className="size-3.5" />
                    <span className="truncate font-mono text-xs">{basename(item.path)}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
            {file ? (
              <>
                <KindGlyph kind={file.kind} />
                <div className="min-w-0 flex-1 truncate font-mono text-xs" title={file.path}>
                  {dirname(file.path) && <span className="text-fg-4">{dirname(file.path)}/</span>}
                  <span className="text-fg-2">{basename(file.path)}</span>
                </div>
                {canToggleSource(file.kind) && (
                  <ChoiceGroup
                    size="sm"
                    aria-label="查看方式"
                    className="hidden sm:inline-flex"
                    options={[
                      { value: "rendered", label: file.kind === "markdown" ? "渲染" : "表格" },
                      { value: "source", label: "原文" },
                    ]}
                    value={mode}
                    onChange={setMode}
                  />
                )}
                {file.kind === "html" && <span className="hidden rounded-[5px] border border-line bg-secondary px-1.5 py-px text-[11px] text-fg-3 sm:inline-block">沙箱渲染</span>}
                {openUrl !== null && (
                  <Button variant="ghost" size="icon-sm" title="在新窗口打开" aria-label="在新窗口打开" onClick={() => openHtmlInNewWindow(openUrl)}>
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
                {data.allowDownload ? (
                  <Button
                    variant="ghost"
                    size={downloading && downloadProgress.percent !== null ? "sm" : "icon-sm"}
                    className={downloading && downloadProgress.percent !== null ? "h-7 gap-1.5 px-2 text-xs text-copper-text tnum" : undefined}
                    disabled={downloading}
                    title={downloading ? "正在下载…" : "下载这个文件"}
                    aria-label={downloading ? "正在下载…" : "下载这个文件"}
                    onClick={() => onDownload(file)}
                  >
                    {downloading ? (
                      <>
                        <LoaderCircle className="size-3.5 animate-spin text-copper-text-dim" aria-hidden="true" />
                        {downloadProgress.percent !== null && <span>{downloadProgress.percent}%</span>}
                      </>
                    ) : (
                      <Download className="size-3.5" aria-hidden="true" />
                    )}
                  </Button>
                ) : (
                  <span className="shrink-0 text-xs text-fg-4">仅在线查看</span>
                )}
              </>
            ) : (
              <span className="text-[13px] text-fg-3">这个工件没有留下文件</span>
            )}
          </div>

          <div className="min-h-0 flex-1 bg-ink-950">
            {file && (
              <FileViewer
                key={file.id}
                file={file}
                files={files}
                previewTarget={previewTarget}
                mode={mode}
                access={access}
                onSelectFile={(targetPath) => setPath(targetPath)}
                onDownload={data.allowDownload ? () => onDownload(file) : undefined}
              />
            )}
            {!file && (
              <div className="grid h-full place-items-center px-6 text-center">
                <p className="text-sm text-fg-2">这个工件没有留下文件</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </ShareFrame>
  );
}

function ShareSkeleton() {
  return (
    <ShareFrame>
      <div className="shrink-0 border-b border-line px-4 py-3 lg:px-6">
        <div className="flex items-start gap-3.5">
          <Skeleton className="hidden size-12 rounded-xl sm:block" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-5 w-64 max-w-full" />
            <Skeleton className="h-3 w-96 max-w-full" />
          </div>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[272px] shrink-0 space-y-2 border-r border-line p-3 lg:block">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-8" style={{ width: `${58 + ((index * 29) % 40)}%` }} />
          ))}
        </div>
        <div className="min-w-0 flex-1 p-10">
          <Skeleton className="mx-auto aspect-[1/1.2] w-full max-w-[640px]" />
        </div>
      </div>
    </ShareFrame>
  );
}
