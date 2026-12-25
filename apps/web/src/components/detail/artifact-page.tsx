import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { FileSearch, Lock, TriangleAlert } from "lucide-react";
import type { ArtifactFile, ArtifactVersion } from "@/lib/types";
import { toast } from "sonner";
import { ApiError } from "@/api";
import { useArtifact } from "@/api/queries";
import { downloadArchive, downloadFile } from "@/lib/download";
import { openHtmlInNewWindow } from "@/lib/content";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { useCopy } from "@/components/copy-button";
import { useDocumentTitle } from "@/lib/use-document-title";
import { ArtifactHeader } from "./artifact-header";
import { FilesSection, VersionsSection } from "./files-panel";
import { PreviewPane } from "./preview-pane";
import { CommentsPanel } from "./comments-panel";
import { ShareDialog } from "./share-dialog";
import { CompareDialog } from "./compare-dialog";
import { EditArtifactDialog } from "./edit-dialog";
import { DeleteDialog } from "./delete-dialog";

export interface ArtifactView {
  /** 地址栏里的 v：固定看某个版本，不填就是最新 */
  v?: number;
  /** 地址栏里的 f：当前打开的文件 */
  f?: string;
}

interface ArtifactPageProps {
  artifactId: string;
  view: ArtifactView;
  onViewChange: (patch: Partial<ArtifactView>) => void;
}

const COMMENTS_KEY = "artkeep.ui.commentsOpen";

function defaultCommentsOpen() {
  try {
    const stored = localStorage.getItem(COMMENTS_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    // 读不到就按屏幕宽度来
  }
  return typeof window !== "undefined" && window.innerWidth >= 1280;
}

type MobileTab = "preview" | "files" | "versions" | "comments";

/** 工件详情：左边是文件和版本，中间是预览，右边是评论；窄屏改成标签切换。 */
export function ArtifactPage({ artifactId, view, onViewChange }: ArtifactPageProps) {
  const navigate = useNavigate();
  const query = useArtifact(artifactId);
  const [shareOpen, setShareOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
  const [tab, setTab] = useState<MobileTab>("preview");
  const { copy } = useCopy();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const isWide = useMediaQuery("(min-width: 1280px)");

  const detail = query.data;
  const artifact = detail?.artifact;
  const versions = useMemo(() => artifact?.versions ?? [], [artifact]);
  const latest = versions[versions.length - 1];
  const version: ArtifactVersion | undefined = useMemo(
    () => versions.find((item) => item.number === view.v) ?? latest,
    [versions, view.v, latest],
  );
  const file: ArtifactFile | undefined = useMemo(() => {
    if (!version) return undefined;
    return version.files.find((item) => item.path === view.f) ?? version.files.find((item) => item.path === version.mainPath) ?? version.files[0];
  }, [version, view.f]);

  useDocumentTitle(artifact?.title);

  // 地址栏里的版本或文件已经不在了（比如切换后对不上），就把地址栏纠正成当前实际看到的
  useEffect(() => {
    if (!version || !latest) return;
    const staleVersion = view.v !== undefined && view.v !== version.number;
    const staleFile = view.f !== undefined && file && view.f !== file.path;
    if (staleVersion || staleFile) {
      onViewChange({ v: version.number === latest.number ? undefined : version.number, f: file?.path });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version?.number, file?.path]);

  const setComments = (open: boolean) => {
    setCommentsOpen(open);
    try {
      localStorage.setItem(COMMENTS_KEY, open ? "1" : "0");
    } catch {
      // 存不了就只在这次访问里记住
    }
  };

  const selectVersion = (number: number) => {
    // 切换版本时，正在看的文件如果还在就继续看它
    const target = versions.find((item) => item.number === number);
    const keep = file && target?.files.some((item) => item.path === file.path) ? file.path : undefined;
    onViewChange({ v: number === latest?.number ? undefined : number, f: keep });
    setTab("preview");
  };

  const copyText = (value: string, label: string, anchor?: HTMLElement | null) => void copy(value, () => toast.success(label), anchor);

  const onDownload = (target: ArtifactFile) => downloadFile(target);
  // 套着沙箱打开：文件里的脚本碰不到登录态
  const openExternal = (html: string) => openHtmlInNewWindow(html);

  if (query.isPending) return <ArtifactSkeleton />;
  if (query.isError || !detail || !artifact || !version || !latest) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    const forbidden = query.error instanceof ApiError && query.error.status === 403;
    return (
      <div className="grid flex-1 place-items-center px-6 py-16">
        <EmptyState
          icon={forbidden ? Lock : notFound ? FileSearch : TriangleAlert}
          title={forbidden ? "你没有权限查看这个工件" : notFound ? "这个工件不存在" : "工件加载失败"}
          description={
            forbidden
              ? "这个工件目前仅创建者可见。如需查阅，请联系创建者在团队中开放，或通过分享链接访问。"
              : notFound
                ? "它可能已经被删除，或者链接里的 ID 不对。"
                : (query.error?.message ?? "请稍后再试")
          }
          actions={
            notFound || forbidden ? (
              <a href="/" className={buttonVariants()}>
                回到工件库
              </a>
            ) : (
              <Button onClick={() => void query.refetch()}>重试</Button>
            )
          }
        />
      </div>
    );
  }

  const filesSection = <FilesSection version={version} selectedPath={file?.path ?? null} onSelect={(path) => onViewChange({ f: path })} />;
  const versionsSection = (
    <VersionsSection
      artifact={artifact}
      authors={detail.authors}
      viewedNumber={version.number}
      onSelect={selectVersion}
      onCompare={() => setCompareOpen(true)}
    />
  );
  // 桌面：文件和版本叠在左栏；窄屏：各占一个标签页
  const filesPanel = (
    <>
      {filesSection}
      {versionsSection}
    </>
  );
  const commentsPanel = (
    <CommentsPanel detail={detail} viewedNumber={version.number} onJumpVersion={selectVersion} onCollapse={isWide ? () => setComments(false) : undefined} />
  );

  return (
    <div className="relative flex h-[calc(100dvh-56px)] flex-col">
      <ArtifactHeader
        detail={detail}
        artifact={artifact}
        version={version}
        latest={latest}
        file={file}
        commentsCount={detail.comments.length}
        commentsOpen={isDesktop ? commentsOpen : tab === "comments"}
        onToggleComments={() => {
          if (isDesktop) setComments(!commentsOpen);
          else setTab(tab === "comments" ? "preview" : "comments");
        }}
        onShare={() => setShareOpen(true)}
        onCompare={() => setCompareOpen(true)}
        onEdit={() => setEditOpen(true)}
        onAppend={() => void navigate({ to: "/publish", search: { artifact: artifact.id } })}
        onDelete={() => setDeleteOpen(true)}
        onBackToLatest={() => selectVersion(latest.number)}
        onCopy={copyText}
        onTagClick={(tag) => void navigate({ from: "/", to: "/", search: { q: tag } })}
        onDownload={(target) => void onDownload(target)}
        onDownloadArchive={() =>
          downloadArchive({ kind: "member", artifactId: artifact.id, versionNumber: version.number }, { fileCount: version.files.length })
        }
      />

      {/* 平板和手机：一次只看一块，用标签切换 */}
      <div
        role="tablist"
        aria-label="工件内容"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-1.5 lg:hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {(
          [
            { id: "preview", label: "预览" },
            { id: "files", label: "文件", count: version.files.length },
            { id: "versions", label: "版本", count: versions.length },
            { id: "comments", label: "评论", count: detail.comments.length },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
              tab === item.id ? "bg-ink-650 font-medium text-foreground" : "text-fg-3 hover:text-fg-2",
            )}
          >
            {item.label}
            {"count" in item && <span className="text-xs text-fg-4 tnum">{item.count}</span>}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[296px] shrink-0 overflow-y-auto border-r border-line lg:block">{filesPanel}</aside>

        <section className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex", tab === "preview" ? "flex" : "hidden")}>
          <PreviewPane
            artifactId={artifact.id}
            file={file}
            files={version.files}
            mainPath={version.mainPath}
            versionNumber={version.number}
            latestNumber={latest.number}
            onBackToLatest={() => selectVersion(latest.number)}
            onSelectFile={(path) => onViewChange({ f: path })}
            onDownload={(target) => void onDownload(target)}
            onOpenExternal={openExternal}
          />
        </section>

        {/* 桌面宽度下不挂载，免得评论框同时存在两份 */}
        {!isDesktop && tab === "files" && <div className="min-h-0 flex-1 overflow-y-auto">{filesSection}</div>}
        {!isDesktop && tab === "versions" && <div className="min-h-0 flex-1 overflow-y-auto">{versionsSection}</div>}
        {!isDesktop && <div className={cn("min-h-0 flex-1", tab === "comments" ? "flex" : "hidden")}>{commentsPanel}</div>}

        {/* 宽屏：评论占一栏，随时可以收起 */}
        {commentsOpen && isWide && (
          <aside className="hidden w-[352px] shrink-0 border-l border-line xl:block">
            {commentsPanel}
          </aside>
        )}
      </div>

      {/* 中等宽度：评论浮在预览上方，不挡住预览的其余部分 */}
      {commentsOpen && isDesktop && !isWide && (
        <aside className="absolute inset-y-0 right-0 z-20 hidden w-[360px] border-l border-line bg-ink-900 shadow-[-30px_0_60px_-30px_rgba(0,0,0,.9)] animate-sheet-in lg:block">
          {commentsPanel}
        </aside>
      )}

      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} detail={detail} />
      <CompareDialog open={compareOpen} onOpenChange={setCompareOpen} artifact={artifact} />
      <EditArtifactDialog open={editOpen} onOpenChange={setEditOpen} detail={detail} />
      <DeleteDialog open={deleteOpen} onOpenChange={setDeleteOpen} artifact={artifact} shares={detail.shares} onDeleted={() => void navigate({ to: "/" })} />
    </div>
  );
}

function ArtifactSkeleton() {
  return (
    <div className="flex h-[calc(100dvh-56px)] flex-col">
      <div className="shrink-0 border-b border-line px-4 pt-3 pb-4 lg:px-6">
        <Skeleton className="h-3 w-40" />
        <div className="mt-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Skeleton className="size-12 rounded-xl" />
            <div className="space-y-2.5">
              <Skeleton className="h-6 w-72" />
              <Skeleton className="h-3 w-96 max-w-full" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[296px] shrink-0 space-y-2 border-r border-line p-3 lg:block">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-8" style={{ width: `${62 + ((i * 31) % 38)}%` }} />
          ))}
        </div>
        <div className="min-w-0 flex-1 p-10">
          <Skeleton className="mx-auto aspect-[1/1.2] w-full max-w-[640px]" />
        </div>
      </div>
    </div>
  );
}
