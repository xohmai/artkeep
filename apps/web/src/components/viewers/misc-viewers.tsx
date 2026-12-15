import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, LoaderCircle } from "lucide-react";
import type { ArtifactFile, FileKind } from "@/lib/types";
import { useDownloadProgress } from "@/lib/download";
import { FILE_KINDS } from "@/lib/file-kind";
import { basename, clamp, formatBytes } from "@/lib/utils";
import { KindIcon } from "@/components/kind-icon";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ZoomPill } from "./zoom-pill";

/** 网页：通过签名预览通道在沙箱里渲染，允许脚本和表单交互，但不开放 allow-same-origin，读不到应用的登录态。 */
export function HtmlViewer({ src }: { src: string }) {
  return (
    <iframe
      title="网页预览"
      sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
      src={src}
      referrerPolicy="no-referrer"
      className="h-full w-full border-0 bg-paper-3"
    />
  );
}

/** 图片：先按容器适配，放大后可以拖动查看。缩放比例相对图片的原始尺寸。 */
export function ImageViewer({ src, alt, vector = false, onError }: { src: string; alt: string; vector?: boolean; onError?: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [manual, setManual] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const loaded = Boolean(natural && natural.w > 0 && natural.h > 0);
  const ratio = loaded ? natural!.w / natural!.h : 16 / 9;
  const naturalWidth = loaded ? natural!.w : Math.max(160, box.w - 96);
  // 位图适配时最多放大到原始尺寸，矢量图不受限
  const fitWidth = Math.min(Math.max(160, box.w - 96), Math.max(90, box.h - 96) * ratio, vector ? Infinity : naturalWidth);
  const zoom = manual ?? fitWidth / naturalWidth;
  const step = (factor: number) => setManual(clamp(Math.round(zoom * factor * 20) / 20, 0.05, 8));

  return (
    <div className="relative h-full">
      <div ref={containerRef} className="flex h-full overflow-auto p-12">
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
          onError={onError}
          className="m-auto max-w-none rounded-md shadow-page"
          style={loaded ? { width: naturalWidth * zoom } : { maxWidth: "100%", maxHeight: "100%" }}
        />
      </div>
      <ZoomPill zoom={zoom} onZoomIn={() => step(1.25)} onZoomOut={() => step(0.8)} onFit={() => setManual(null)} />
    </div>
  );
}

/** 音频和视频：用浏览器自带的播放器，按地址边下边播。 */
export function MediaViewer({ src, kind }: { src: string; kind: "audio" | "video" }) {
  return (
    <div className="grid h-full place-items-center overflow-auto p-8">
      {kind === "audio" ? (
        <div className="w-full max-w-xl rounded-xl border border-line bg-card p-5 shadow-card animate-rise-in">
          <audio controls src={src} preload="metadata" className="w-full" />
        </div>
      ) : (
        <video controls src={src} preload="metadata" playsInline className="max-h-full max-w-full rounded-md shadow-page" />
      )}
    </div>
  );
}

/** 看不了内容的原因，文件类型之外的那几种 */
export type FallbackReason = "too_large" | "password" | "unreadable";

const NO_PREVIEW: Record<FallbackReason, { title: string; body: string }> = {
  too_large: {
    title: "文件比较大，没有做在线预览",
    body: "文件体积超过在线预览上限，请下载原件在本地打开。",
  },
  password: {
    title: "这个 PDF 设了打开密码",
    body: "带密码的文件没法在线预览。可以下载原件，再用密码打开。",
  },
  unreadable: {
    title: "这个文件打不开",
    body: "解析时出了错：文件可能已经损坏，或者后缀和实际格式对不上。可以下载原件，在本地打开看看。",
  },
};

/** 按文件类型说明为什么看不了。没列出的类型都是「不支持在线预览」 */
const BY_KIND: Partial<Record<FileKind, { title: string; body: string }>> = {
  pptx: {
    title: "演示文稿暂不支持在线预览",
    body: "可以先下载原件，在 PowerPoint、Keynote 或 WPS 里打开。",
  },
};
const NOT_SUPPORTED = { title: "这个格式不支持在线预览", body: "请下载原件后在本地打开。" };

interface FallbackViewerProps {
  file: ArtifactFile;
  /** 看不了的原因。不传就按文件类型说 */
  reason?: FallbackReason;
  onDownload?: () => void;
}

/** 看不了内容时把话说清楚：是什么文件、为什么看不了、现在能做什么。 */
export function FallbackViewer({ file, reason, onDownload }: FallbackViewerProps) {
  const meta = (reason && NO_PREVIEW[reason]) || BY_KIND[file.kind] || NOT_SUPPORTED;
  const progress = useDownloadProgress(file.id);
  const downloading = progress !== null;
  return (
    <div className="grid h-full place-items-center overflow-auto px-6">
      <div className="flex w-full max-w-sm flex-col items-center text-center animate-rise-in">
        <KindIcon kind={file.kind} path={file.path} size="lg" showExt className="mb-5" />
        <h3 className="font-serif text-lg font-semibold text-foreground">{meta.title}</h3>
        <p className="mt-2 text-[13px] leading-6 text-fg-3">{meta.body}</p>
        <dl className="mt-6 grid w-full grid-cols-[auto_1fr] gap-x-5 gap-y-2 rounded-lg border border-line bg-card px-4 py-3.5 text-left text-[13px] shadow-card">
          <dt className="text-fg-4">文件名</dt>
          <dd className="truncate font-mono text-xs leading-5 text-fg-2">{basename(file.path)}</dd>
          <dt className="text-fg-4">类型</dt>
          <dd className="text-fg-2">{FILE_KINDS[file.kind].label}</dd>
          <dt className="text-fg-4">大小</dt>
          <dd className="text-fg-2 tnum">{formatBytes(file.size)}</dd>
        </dl>
        {onDownload && (
          <div className="mt-5 flex w-full max-w-[240px] flex-col items-center gap-2.5">
            <Button className="w-full" disabled={downloading} onClick={onDownload}>
              {downloading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
              <span className="tnum">
                {downloading ? (progress.percent !== null ? `下载中 ${progress.percent}%` : "正在下载…") : "下载原件"}
              </span>
            </Button>
            {downloading && (
              <div className="w-full space-y-1 animate-fade-in">
                <Progress value={progress.percent ?? 0} className="h-1.5" aria-label="下载进度" />
                <p className="text-xs text-fg-4 tnum">
                  {progress.total > 0 ? `${formatBytes(progress.loaded)} / ${formatBytes(progress.total)}` : formatBytes(progress.loaded)}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ViewerError({ onRetry }: { onRetry: () => void }): ReactNode {
  return (
    <div className="grid h-full place-items-center px-6">
      <div className="flex flex-col items-center text-center">
        <p className="text-sm text-fg-2">内容没有加载出来</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          重试
        </Button>
      </div>
    </div>
  );
}

/** 预览区里的加载态：几行渐隐的骨架 */
export function ViewerSkeleton({ rows = 6 }: { rows?: number }): ReactNode {
  return (
    <div className="h-full overflow-hidden px-10 py-10" aria-busy="true" aria-label="正在加载预览">
      <div className="mx-auto max-w-[760px] space-y-3 animate-fade-in">
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            className="h-3 animate-pulse rounded-full bg-ink-750"
            style={{ width: `${[38, 92, 100, 84, 96, 70, 88, 60][i % 8]}%`, opacity: 1 - (i % 5) * 0.12 }}
          />
        ))}
      </div>
    </div>
  );
}
