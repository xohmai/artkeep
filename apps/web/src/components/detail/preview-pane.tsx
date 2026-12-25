import { useEffect, useState } from "react";
import { Download, ExternalLink, History, LoaderCircle, Terminal } from "lucide-react";
import type { ArtifactFile } from "@/lib/types";
import { type PreviewTarget } from "@/lib/content";
import { buildArtifactFileHref } from "@/lib/markdown-links";
import { useDownloadProgress } from "@/lib/download";
import { basename, dirname } from "@/lib/utils";
import { KindGlyph } from "@/components/kind-icon";
import { ChoiceGroup } from "@/components/choice-group";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { canToggleSource, FileViewer, type PreviewMode } from "@/components/viewers/file-viewer";

interface PreviewPaneProps {
  artifactId: string;
  file: ArtifactFile | undefined;
  /** 当前版本的全部文件 */
  files: readonly ArtifactFile[];
  /** 当前版本的主文件路径 */
  mainPath: string;
  /** 正在查看的版本号 */
  versionNumber: number;
  latestNumber: number;
  onBackToLatest: () => void;
  onSelectFile: (path: string) => void;
  onDownload: (file: ArtifactFile) => void;
  onOpenExternal: (url: string) => void;
}

/** 右侧主区域：文件名和常用操作在顶上，下面是预览。 */
export function PreviewPane({ artifactId, file, files, mainPath, versionNumber, latestNumber, onBackToLatest, onSelectFile, onDownload, onOpenExternal }: PreviewPaneProps) {
  const [mode, setMode] = useState<PreviewMode>("rendered");
  useEffect(() => setMode("rendered"), [file?.id]);
  const downloadProgress = useDownloadProgress(file?.id);
  const downloading = downloadProgress !== null;

  const previewTarget: PreviewTarget = { kind: "member", artifactId, versionNumber };
  const isLatest = versionNumber === latestNumber;
  const openUrl = (() => {
    if (file?.kind !== "html") return null;
    const params = new URLSearchParams();
    if (!isLatest) params.set("v", String(versionNumber));
    if (file.path !== mainPath) params.set("f", file.path);
    const suffix = params.toString();
    return `/p/${encodeURIComponent(artifactId)}${suffix ? `?${suffix}` : ""}`;
  })();
  const cliCommand = file
    ? `artkeep get ${artifactId}${isLatest ? "" : ` -v ${versionNumber}`} --path "${file.path}"`
    : "";

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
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
            <CopyButton value={cliCommand} label="复制 CLI 读取命令" title={`复制 CLI 读取命令：${cliCommand}`} className="[&_svg]:size-3.5" />
            {openUrl !== null && (
              <Button variant="ghost" size="icon-sm" title="在新窗口打开" aria-label="在新窗口打开" onClick={() => onOpenExternal(openUrl)}>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Button>
            )}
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
          </>
        ) : (
          <span className="text-[13px] text-fg-3">这个版本没有文件</span>
        )}
      </div>

      {!isLatest && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-copper-wash/60 px-3 text-xs text-copper-text-bright animate-fade-in">
          <History className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tnum">
            正在查看历史版本 v{versionNumber}，这是当时发布的文件
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 rounded-[6px] px-2 text-xs text-copper-text-bright hover:bg-copper-wash-2 hover:text-copper-text-bright"
            onClick={onBackToLatest}
          >
            回到最新 v{latestNumber}
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 bg-ink-950">
        {file && (
          <FileViewer
            key={file.id}
            file={file}
            files={files}
            previewTarget={previewTarget}
            mode={mode}
            onSelectFile={onSelectFile}
            fileHref={(path) => buildArtifactFileHref(artifactId, path, isLatest ? undefined : versionNumber)}
            onDownload={() => onDownload(file)}
          />
        )}
        {!file && (
          <div className="grid h-full place-items-center px-6 text-center">
            <div>
              <Terminal className="mx-auto size-6 text-fg-4" aria-hidden="true" />
              <p className="mt-3 text-sm text-fg-2">这个版本没有留下文件</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
