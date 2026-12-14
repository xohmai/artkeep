/* PDF：每一页画在一张画布上，像一叠纸。解码在 worker 里做；滚到附近才画那一页，长文档不会卡。 */

import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { ArtifactFile } from "@/lib/types";
import { contentUrl, type SharedAccess } from "@/lib/content";
import { PageNav, ZoomPill, useFitZoom } from "./zoom-pill";
import { FallbackViewer, ViewerError } from "./misc-viewers";

// 解码在单独的 worker 里做
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// 中英文等字体的映射表、标准字体和部分图片格式的解码器不在 JS 包里，
// 开发和构建前从依赖里拷到了 /pdfjs/（见 scripts/copy-pdfjs-assets.mjs）
const ASSETS = "/pdfjs/";

function openPdf(src: string) {
  return pdfjs.getDocument({
    url: src,
    cMapUrl: `${ASSETS}cmaps/`,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
  });
}

/** A4 比例的一张纸，内容还没出来时先占着位置 */
function BlankPage({ width, height, zoom, className = "" }: { width: number; height: number; zoom: number; className?: string }) {
  const widths = [64, 92, 100, 86, 98, 74, 90, 58, 100, 94, 80];
  return (
    <article
      className={`paper-scope relative shrink-0 overflow-hidden rounded-[3px] bg-paper-3 shadow-page ${className}`}
      style={{ width, height }}
      aria-busy="true"
      aria-label="正在加载 PDF"
    >
      <div className="space-y-4 px-12 pt-14 animate-pulse" style={{ zoom }}>
        {widths.map((item, i) => (
          <div key={i} className="h-3 rounded-full bg-ink-text/10" style={{ width: `${item}%` }} />
        ))}
      </div>
    </article>
  );
}

/** 一页：先按量好的尺寸占位，滚到附近才开始画。缩放变了就重画 */
function PdfPage({ doc, number, width, height, scale }: { doc: PDFDocumentProxy; number: number; width: number; height: number; scale: number }) {
  const holder = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = holder.current;
    const root = el?.closest<HTMLElement>("[data-pdf-scroll]");
    if (!el || !root) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { root, rootMargin: "800px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    setDrawn(false);
    void doc.getPage(number).then(
      (page) => {
        if (cancelled) return;
        const element = canvas.current;
        const context = element?.getContext("2d");
        if (!element || !context) return;
        // 画多细跟着缩放和屏幕像素密度走，最多 4 倍
        const ratio = Math.min(4, Math.max(0.25, scale * (window.devicePixelRatio || 1)));
        const box = page.getViewport({ scale: 1 });
        element.width = Math.max(1, Math.floor(box.width * ratio));
        element.height = Math.max(1, Math.floor(box.height * ratio));
        task = page.render({ canvas: element, canvasContext: context, viewport: page.getViewport({ scale: ratio }) });
        task.promise.then(
          () => {
            if (!cancelled) setDrawn(true);
          },
          () => {
            // 被取消，或者这一页画不出来：保持占位
          },
        );
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, number, scale, visible]);

  return (
    <article
      ref={holder}
      data-page={number}
      className="paper-scope relative shrink-0 justify-self-center overflow-hidden rounded-[3px] bg-paper-3 shadow-page"
      style={{ width, height }}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {!drawn && <BlankPage width={width} height={height} zoom={scale} className="shadow-none" />}
    </article>
  );
}

interface PdfViewerProps {
  file: ArtifactFile;
  access?: SharedAccess;
  onDownload?: () => void;
}

export function PdfViewer({ file, access, onDownload }: PdfViewerProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  /** 每一页在 1 倍时的宽高 */
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [failure, setFailure] = useState<"password" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const total = sizes.length;

  const src = contentUrl(file, access);
  useEffect(() => {
    let cancelled = false;
    setDoc(null);
    setSizes([]);
    setFailure(null);
    setPage(1);
    const task = openPdf(src);
    void (async () => {
      const loaded = await task.promise;
      const measured: { w: number; h: number }[] = [];
      for (let n = 1; n <= loaded.numPages; n += 1) {
        const box = (await loaded.getPage(n)).getViewport({ scale: 1 });
        measured.push({ w: box.width, h: box.height });
      }
      return { loaded, measured };
    })().then(
      (result) => {
        // 已经取消：文档在清理函数里随加载任务一起销毁了
        if (cancelled) return;
        setSizes(result.measured);
        setDoc(result.loaded);
      },
      (error: unknown) => {
        if (!cancelled) setFailure(error instanceof pdfjs.PasswordException ? "password" : "failed");
      },
    );
    return () => {
      cancelled = true;
      void task.destroy().catch(() => undefined);
    };
  }, [src, attempt]);

  // 「适合宽度」按最宽的一页算（文档里可能竖版、横版混排），窄的页各自居中
  const widest = sizes.reduce((max, size) => Math.max(max, size.w), 0);
  const { zoom, zoomIn, zoomOut, fitWidth } = useFitZoom(scroller, widest || 595, 64, 0.3, 3);

  // 当前看的是第几页：取滚动区顶部附近的那一页
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const pages = Array.from(root.querySelectorAll<HTMLElement>("[data-page]"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setPage(Number((entry.target as HTMLElement).dataset.page));
        }
      },
      { root, rootMargin: "-10% 0px -80% 0px", threshold: 0 },
    );
    pages.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [total]);

  if (failure === "password") return <FallbackViewer file={file} reason="password" onDownload={onDownload} />;
  if (failure === "failed") return <ViewerError onRetry={() => setAttempt((count) => count + 1)} />;

  const goTo = (target: number) => {
    const next = Math.max(1, Math.min(total, target));
    scroller.current?.querySelector(`[data-page="${next}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="relative h-full">
      <div ref={scroller} data-pdf-scroll className="h-full overflow-auto px-6 py-8" tabIndex={0} aria-label="PDF 预览">
        <div className="mx-auto grid w-max gap-7">
          {doc
            ? sizes.map((size, i) => <PdfPage key={i} doc={doc} number={i + 1} width={size.w * zoom} height={size.h * zoom} scale={zoom} />)
            : // 真实的页宽要等文档打开才知道，先按 A4 摆一张
              <BlankPage width={595 * zoom} height={842 * zoom} zoom={zoom} />}
        </div>
      </div>
      <ZoomPill zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onFit={fitWidth}>
        {doc && <PageNav page={page} total={total} onPrev={() => goTo(page - 1)} onNext={() => goTo(page + 1)} />}
      </ZoomPill>
    </div>
  );
}
