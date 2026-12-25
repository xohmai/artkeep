/* 按文件类型挑预览器。PDF、图片、音视频直接用内容地址；其它类型先把内容取回来，整理成预览器要的形状。 */

import { lazy, Suspense, useState } from "react";
import { ApiError } from "@artkeep/contract";
import type { ArtifactFile } from "@/lib/types";
import { contentUrl, isTooLargeToPreview, needsLoading, previewFileUrl, type PreviewTarget, type SharedAccess } from "@/lib/content";
import { useFileContent, usePreviewToken } from "@/api/queries";
import { CsvViewer, SheetViewer } from "./sheet-viewer";
import { TextViewer } from "./text-viewer";
import { FallbackViewer, HtmlViewer, ImageViewer, MediaViewer, ViewerError, ViewerSkeleton, type FallbackReason } from "./misc-viewers";

export type PreviewMode = "rendered" | "source";

// 这几个库都不小，打开对应类型的文件时才下载
const PdfViewer = lazy(() => import("./doc-viewer").then((module) => ({ default: module.PdfViewer })));
const DocxViewer = lazy(() => import("./docx-viewer").then((module) => ({ default: module.DocxViewer })));
const MarkdownViewer = lazy(() => import("./markdown-viewer").then((module) => ({ default: module.MarkdownViewer })));

interface FileViewerProps {
  file: ArtifactFile;
  /** 当前版本的全部文件，用于 Markdown 解析相对路径图片与文件链接 */
  files?: readonly ArtifactFile[];
  /** HTML 签名预览目标（成员详情传版本，分享页传 access） */
  previewTarget?: PreviewTarget;
  /** Markdown、CSV、JSON 可以在「渲染」和「原文」之间切换 */
  mode?: PreviewMode;
  /** 不传就不给下载入口，比如仅在线查看的分享链接 */
  onDownload?: () => void;
  /** 在当前预览区切换到同版本内的其他文件 */
  onSelectFile?: (path: string) => void;
  /** 构造站内文件链接（成员页支持 Cmd/Ctrl+点击新标签打开） */
  fileHref?: (path: string) => string;
  /** 公开分享页带上它：内容改从分享链接取，只给最新版本的文件 */
  access?: SharedAccess;
}

export function FileViewer({ file, files, previewTarget, mode = "rendered", onDownload, onSelectFile, fileHref, access }: FileViewerProps) {
  const query = useFileContent(file, access);
  const preview = usePreviewToken(previewTarget ?? null, file.kind === "html");
  const content = query.data ?? null;
  const src = contentUrl(file, access);
  const fallback = (reason?: FallbackReason) => <FallbackViewer file={file} reason={reason} onDownload={onDownload} />;
  // 浏览器认不出的图片格式，加载时会报错
  const [imageFailed, setImageFailed] = useState(false);

  if (isTooLargeToPreview(file)) return fallback("too_large");
  if (imageFailed) return fallback("unreadable");
  if (file.kind === "html") {
    if (preview.isError) return <ViewerError onRetry={() => void preview.refetch()} />;
    if (preview.isPending || !preview.data) return <ViewerSkeleton />;
    return <HtmlViewer src={previewFileUrl(preview.data.token, file.path)} />;
  }
  // 文件解析不了：重试没有用，直接说明情况
  if (query.isError) {
    return query.error instanceof ApiError && query.error.code === "unreadable" ? fallback("unreadable") : <ViewerError onRetry={() => void query.refetch()} />;
  }
  if (needsLoading(file.kind) && query.isPending) return <ViewerSkeleton />;

  const text = content?.kind === "text" ? content.text : null;
  const wantSource = mode === "source";

  switch (file.kind) {
    case "pdf":
      return (
        <Suspense fallback={<ViewerSkeleton />}>
          <PdfViewer file={file} access={access} onDownload={onDownload} />
        </Suspense>
      );
    case "docx":
      return content?.kind === "docx" ? (
        <Suspense fallback={<ViewerSkeleton />}>
          <DocxViewer document={content.document} file={file} onDownload={onDownload} />
        </Suspense>
      ) : (
        fallback()
      );
    case "xlsx":
      return content?.kind === "sheet" ? <SheetViewer sheets={content.sheets} truncated={content.truncated} /> : fallback();
    case "image":
      return <ImageViewer src={src} alt={file.path} vector={file.contentType.includes("svg")} onError={() => setImageFailed(true)} />;
    case "csv":
      return text === null ? (
        fallback()
      ) : wantSource ? (
        <TextViewer text={text} path={file.path} />
      ) : (
        <CsvViewer text={text} />
      );
    case "markdown":
      return text === null ? (
        fallback()
      ) : wantSource ? (
        <TextViewer text={text} path={file.path} />
      ) : (
        <Suspense fallback={<ViewerSkeleton />}>
          <MarkdownViewer
            text={text}
            filePath={file.path}
            files={files}
            access={access}
            onSelectFile={onSelectFile}
            fileHref={fileHref}
          />
        </Suspense>
      );
    case "json":
    case "text":
    case "code":
      return text !== null ? <TextViewer text={text} path={file.path} /> : fallback();
    case "audio":
    case "video":
      return <MediaViewer src={src} kind={file.kind} />;
    default:
      return fallback();
  }
}

/** 哪些格式提供「渲染 / 原文」切换 */
export function canToggleSource(kind: ArtifactFile["kind"]): boolean {
  return kind === "markdown" || kind === "csv";
}
