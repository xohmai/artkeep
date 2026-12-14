/* Word：渲染库把文档排成一页页的 HTML。解析在取内容那一步就做完了（见 lib/content.ts），
   这里只管把它摆出来、记页码和缩放。 */

import { useEffect, useRef, useState } from "react";
import { renderDocument } from "docx-preview";
import type { ArtifactFile } from "@/lib/types";
import { DOCX_OPTIONS } from "@/lib/content";
import { cn } from "@/lib/utils";
import { PageNav, ZoomPill, useFitZoom } from "./zoom-pill";
import { FallbackViewer, ViewerSkeleton } from "./misc-viewers";

interface DocxViewerProps {
  /** 解析好的文档 */
  document: unknown;
  file: ArtifactFile;
  onDownload?: () => void;
}

export function DocxViewer({ document: parsed, file, onDownload }: DocxViewerProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [total, setTotal] = useState(0);
  const [pageWidth, setPageWidth] = useState(794);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    let cancelled = false;
    el.replaceChildren();
    setState("loading");
    renderDocument(parsed as Parameters<typeof renderDocument>[0], DOCX_OPTIONS).then(
      (nodes) => {
        if (cancelled) return;
        el.replaceChildren(...nodes);
        const pages = el.querySelectorAll<HTMLElement>("section.docx");
        setTotal(pages.length);
        // 「适合宽度」按最宽的那一页算（文档里可能竖版、横版混排），窄的页在容器里居中
        setPageWidth(Math.max(0, ...Array.from(pages, (page) => page.offsetWidth)) || 794);
        setState("ready");
      },
      () => {
        if (!cancelled) setState("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [parsed]);

  const { zoom, zoomIn, zoomOut, fitWidth } = useFitZoom(scroller, pageWidth, 64, 0.3, 3);

  // 当前看的是第几页：取滚动区顶部附近的那一页
  useEffect(() => {
    const root = scroller.current;
    if (!root || total === 0) return;
    const pages = Array.from(root.querySelectorAll<HTMLElement>("section.docx"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setPage(pages.indexOf(entry.target as HTMLElement) + 1);
        }
      },
      { root, rootMargin: "-10% 0px -80% 0px", threshold: 0 },
    );
    pages.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [total]);

  if (state === "failed") return <FallbackViewer file={file} reason="unreadable" onDownload={onDownload} />;

  const goTo = (target: number) => {
    const next = Math.max(1, Math.min(total, target));
    holder.current?.querySelectorAll<HTMLElement>("section.docx")[next - 1]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="relative h-full">
      {/* 滚动区和文档容器一直在：量「适合宽度」要靠滚动区，文档是画进容器里的 */}
      <div ref={scroller} className="h-full overflow-auto px-6 py-8" tabIndex={0} aria-label="Word 文档预览">
        <div ref={holder} className={cn("docx-paper paper-scope origin-top mx-auto w-fit", state !== "ready" && "invisible")} style={{ zoom }} />
      </div>
      {state === "loading" && (
        <div className="absolute inset-0 bg-ink-950">
          <ViewerSkeleton />
        </div>
      )}
      <ZoomPill zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onFit={fitWidth}>
        {total > 0 && <PageNav page={page} total={total} onPrev={() => goTo(page - 1)} onNext={() => goTo(page + 1)} />}
      </ZoomPill>
    </div>
  );
}
