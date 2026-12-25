import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  Ellipsis,
  FilePlus2,
  FolderArchive,
  GitCompare,
  Hash,
  Link2,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Terminal,
  Trash2,
} from "lucide-react";
import type { Artifact, ArtifactDetail, ArtifactFile, ArtifactVersion } from "@/lib/types";
import { archiveDownloadKey, useDownloadProgress } from "@/lib/download";
import { basename, formatBytes, formatDate, formatRelativeTime } from "@/lib/utils";
import { KindIcon } from "@/components/kind-icon";
import { Dot, SourceTag, TagChip, UserAvatar, VersionBadge, VisibilityBadge } from "@/components/bits";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shareStatus } from "@/lib/share";
import { useCurrentUser } from "@/lib/session";

interface ArtifactHeaderProps {
  detail: ArtifactDetail;
  artifact: Artifact;
  /** 正在查看的版本 */
  version: ArtifactVersion;
  latest: ArtifactVersion;
  file: ArtifactFile | undefined;
  commentsCount: number;
  commentsOpen: boolean;
  onToggleComments: () => void;
  onShare: () => void;
  onCompare: () => void;
  onEdit: () => void;
  onAppend: () => void;
  onDelete: () => void;
  onBackToLatest: () => void;
  /** 把文字复制到剪贴板并给出提示 */
  onCopy: (value: string, label: string, anchor?: HTMLElement | null) => void;
  onTagClick: (tag: string) => void;
  onDownload: (file: ArtifactFile) => void;
  onDownloadArchive: () => void;
}

/** 详情页顶部：标题、版本与来源、标签，以及评论、分享、下载和更多操作。 */
export function ArtifactHeader({
  detail,
  artifact,
  version,
  latest,
  file,
  commentsCount,
  commentsOpen,
  onToggleComments,
  onShare,
  onCompare,
  onEdit,
  onAppend,
  onDelete,
  onBackToLatest,
  onCopy,
  onTagClick,
  onDownload,
  onDownloadArchive,
}: ArtifactHeaderProps) {
  const isLatest = version.number === latest.number;
  const me = useCurrentUser();
  // 只有发布人和管理员能删除或修改可见范围
  const canManage = me?.role === "admin" || me?.id === artifact.createdById;
  const canDelete = canManage;
  const foreignPrivate = artifact.visibility === "private" && Boolean(me && me.id !== artifact.createdById);
  const main = version.files.find((item) => item.path === version.mainPath) ?? version.files[0];
  const fileDownload = useDownloadProgress(file?.id);
  const mainDownload = useDownloadProgress(main?.id);
  const archiveDownload = useDownloadProgress(
    archiveDownloadKey({ kind: "member", artifactId: artifact.id, versionNumber: version.number }),
  );
  const activeDownload = fileDownload ?? mainDownload ?? archiveDownload;
  const totalSize = version.files.reduce((sum, item) => sum + item.size, 0);
  const author = detail.authors[version.authorId];
  const activeShares = detail.shares.filter((share) => shareStatus(share) === "active").length;
  const pageUrl = `${window.location.origin}/a/${artifact.id}${isLatest ? "" : `?v=${version.number}`}`;
  const cliCommand = `artkeep get ${artifact.id}${isLatest ? "" : ` --version ${version.number}`}${file ? ` --path "${file.path}"` : ""}`;

  return (
    <header className="shrink-0 border-b border-line px-4 pt-3 pb-3 lg:px-6">
      <div className="flex items-center gap-1.5 text-xs text-fg-3">
        <Link
          to="/"
          className="inline-flex h-6 items-center gap-1 rounded outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          工件库
        </Link>
        <ChevronRight className="size-3 text-fg-4" aria-hidden="true" />
        <span className={detail.projectName ? "font-mono" : "text-fg-4"}>{detail.projectName ?? "未归入项目"}</span>
        <span className="ml-auto inline-flex items-center gap-1.5">
          <span className="text-fg-4">ID</span>
          <button
            type="button"
            onClick={(event) => onCopy(artifact.id, "工件 ID 已复制", event.currentTarget)}
            title="复制工件 ID"
            className="rounded-[5px] border border-line bg-ink-950/50 px-1.5 py-px font-mono text-[11.5px] leading-[18px] text-fg-2 outline-none transition-colors hover:border-copper-line hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {artifact.id}
          </button>
        </span>
      </div>

      {/* 窄屏时标题独占一行，操作按钮挪到标题下面 */}
      <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-3.5">
        <KindIcon kind={main?.kind ?? "other"} path={version.mainPath} size="lg" showExt className="mt-0.5 hidden sm:inline-grid" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-[22px] leading-[1.3] font-semibold text-foreground" title={artifact.title}>
            {artifact.title}
          </h1>
          {/* 每段是一个整体，换行时不会把分隔点甩在行尾 */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-fg-3 sm:gap-x-2">
            <span className="inline-flex items-center gap-1.5">
              <VersionBadge n={version.number} size="sm" />
              {isLatest ? (
                <span className="text-copper-text">最新版本</span>
              ) : (
                <button
                  type="button"
                  onClick={onBackToLatest}
                  className="rounded text-copper-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/60 tnum"
                >
                  查看最新 v{latest.number}
                </button>
              )}
            </span>
            <Dot className="hidden sm:inline-block" />
            <span className="tnum">
              {version.files.length} 个文件 · {formatBytes(totalSize)}
            </span>
            <Dot className="hidden sm:inline-block" />
            <span className="inline-flex items-center gap-1.5">
              <UserAvatar name={author?.name ?? "?"} size="sm" className="size-4 text-[9px]" />
              <span>{author?.name ?? "未知"}</span>
              <SourceTag source={version.source} />
            </span>
            <Dot className="hidden sm:inline-block" />
            {canManage ? (
              <button
                type="button"
                onClick={onShare}
                title="点击调整可见范围或管理分享"
                className="rounded outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <VisibilityBadge visibility={artifact.visibility} foreignPrivate={foreignPrivate} size="sm" />
              </button>
            ) : (
              <VisibilityBadge visibility={artifact.visibility} foreignPrivate={foreignPrivate} size="sm" />
            )}
            <Dot className="hidden sm:inline-block" />
            <span className="tnum" title={formatDate(version.createdAt)}>
              {formatRelativeTime(version.createdAt)}发布
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant={commentsOpen ? "secondary" : "outline"} size="sm" aria-pressed={commentsOpen} onClick={onToggleComments} title="评论">
            <MessageSquare aria-hidden="true" />
            <span className="hidden sm:inline">评论</span>
            {commentsCount > 0 && <span className="tnum">{commentsCount}</span>}
          </Button>
          <Button variant="outline" size="sm" onClick={onShare}>
            <Link2 aria-hidden="true" />
            <span className="hidden sm:inline">分享</span>
            {activeShares > 0 && <span className="tnum">{activeShares}</span>}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" disabled={!main} title={main ? `下载 ${basename(main.path)}` : "这个版本没有文件"}>
                {activeDownload ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                <span className="hidden sm:inline tnum">
                  {activeDownload ? (activeDownload.percent !== null ? `下载中 ${activeDownload.percent}%` : "下载中…") : "下载"}
                </span>
                <ChevronDown className="text-primary-foreground/60" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>下载原件</DropdownMenuLabel>
              {file && (
                <DropdownMenuItem disabled={fileDownload !== null} onSelect={() => onDownload(file)}>
                  {fileDownload ? <LoaderCircle className="animate-spin text-copper-text-dim!" /> : <Download />}
                  <span className="truncate">{basename(file.path)}</span>
                  <span className="ml-auto pl-3 text-xs text-fg-4 tnum">
                    {fileDownload ? (fileDownload.percent !== null ? `${fileDownload.percent}%` : "下载中…") : formatBytes(file.size)}
                  </span>
                </DropdownMenuItem>
              )}
              {main && file?.path !== main.path && (
                <DropdownMenuItem disabled={mainDownload !== null} onSelect={() => onDownload(main)}>
                  {mainDownload ? <LoaderCircle className="animate-spin text-copper-text-dim!" /> : <Download />}
                  <span className="truncate">
                    {basename(main.path)}
                    <span className="ml-1.5 text-xs text-fg-4">主文件</span>
                  </span>
                  {mainDownload && (
                    <span className="ml-auto pl-3 text-xs text-fg-4 tnum">
                      {mainDownload.percent !== null ? `${mainDownload.percent}%` : "下载中…"}
                    </span>
                  )}
                </DropdownMenuItem>
              )}
              {version.files.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={archiveDownload !== null} onSelect={onDownloadArchive}>
                    {archiveDownload ? <LoaderCircle className="animate-spin text-copper-text-dim!" /> : <FolderArchive />}
                    <span className="truncate">下载全部 (.zip)</span>
                    <span className="ml-auto pl-3 text-xs text-fg-4 tnum">
                      {archiveDownload ? "准备中…" : `${version.files.length} 个 · ${formatBytes(totalSize)}`}
                    </span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="更多操作" title="更多操作">
                <Ellipsis className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onSelect={onEdit} disabled={!canManage} title={canManage ? undefined : "只有发布人和管理员能编辑"}>
                <Pencil />
                编辑信息
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onAppend}>
                <FilePlus2 />
                追加版本
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCompare} disabled={artifact.versions.length < 2}>
                <GitCompare />
                对比版本
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={(event) => onCopy(pageUrl, "链接已复制", event.target instanceof HTMLElement ? event.target : null)}>
                <Link2 />
                复制链接
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(event) => onCopy(artifact.id, "工件 ID 已复制", event.target instanceof HTMLElement ? event.target : null)}>
                <Hash />
                复制工件 ID
                <span className="ml-auto pl-4 font-mono text-[11px] text-fg-4">{artifact.id}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(event) => onCopy(cliCommand, "CLI 读取命令已复制", event.target instanceof HTMLElement ? event.target : null)}>
                <Terminal />
                复制 CLI 读取命令
              </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete} disabled={!canDelete} title={canDelete ? undefined : "只有发布人和管理员能删除"}>
            <Trash2 />
            删除工件
          </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {artifact.description && (
        <p className="mt-2 break-words pl-[62px] text-[13px] leading-5 text-fg-3 max-sm:pl-0">{artifact.description}</p>
      )}

      {artifact.tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pl-[62px] max-sm:pl-0">
          {artifact.tags.map((tag) => (
            <TagChip key={tag} name={tag} onClick={() => onTagClick(tag)} />
          ))}
        </div>
      )}
    </header>
  );
}
