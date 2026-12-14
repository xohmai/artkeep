import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronUp, ZoomIn, ZoomOut } from "lucide-react";
import { clamp, cn } from "@/lib/utils";

/** 量出容器的可用宽度，给出「适合宽度」的缩放比例。 */
export function useFitZoom(ref: RefObject<HTMLElement | null>, baseWidth: number, padding = 64, min = 0.4, max = 1.25) {
  const [fit, setFit] = useState(1);
  const [manual, setManual] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setFit(clamp((el.clientWidth - padding) / baseWidth, min, max));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, baseWidth, padding, min, max]);

  return {
    zoom: manual ?? fit,
    fit,
    isFit: manual === null,
    setManual,
    zoomIn: () => setManual((value) => clamp(Math.round(((value ?? fit) * 1.2) / 0.05) * 0.05, min, 3)),
    zoomOut: () => setManual((value) => clamp(Math.round(((value ?? fit) / 1.2) / 0.05) * 0.05, min, 3)),
    fitWidth: () => setManual(null),
  };
}

const PILL_BUTTON =
  "grid size-7 place-items-center rounded-full text-fg-2 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40";

/** 悬浮在预览区底部的缩放控件。 */
export function ZoomPill({ zoom, onZoomIn, onZoomOut, onFit, children }: { zoom: number; onZoomIn: () => void; onZoomOut: () => void; onFit: () => void; children?: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
      <div className="pointer-events-auto flex h-9 items-center gap-0.5 rounded-full border border-line-2 bg-ink-800/95 p-1 shadow-pop backdrop-blur-md animate-rise-in">
        {children}
        <button type="button" aria-label="缩小" title="缩小" className={PILL_BUTTON} onClick={onZoomOut} disabled={zoom <= 0.4}>
          <ZoomOut className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          title="适合宽度"
          onClick={onFit}
          className="h-7 min-w-12 rounded-full px-2 text-xs text-fg-2 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 tnum"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" aria-label="放大" title="放大" className={PILL_BUTTON} onClick={onZoomIn} disabled={zoom >= 3}>
          <ZoomIn className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** 分页文档的翻页控件，放在缩放控件前面。 */
export function PageNav({ page, total, onPrev, onNext }: { page: number; total: number; onPrev: () => void; onNext: () => void }) {
  return (
    <>
      <button type="button" aria-label="上一页" title="上一页" className={PILL_BUTTON} onClick={onPrev} disabled={page <= 1}>
        <ChevronUp className="size-3.5" aria-hidden="true" />
      </button>
      <span className={cn("min-w-12 px-1.5 text-center text-xs text-fg-2 tnum")} aria-live="polite">
        {page} / {total}
      </span>
      <button type="button" aria-label="下一页" title="下一页" className={PILL_BUTTON} onClick={onNext} disabled={page >= total}>
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </button>
      <span className="mx-1 h-4 w-px bg-line-2" aria-hidden="true" />
    </>
  );
}

/** 预览区右上角的小开关，比如「自动换行」。 */
export function CornerControl({ children }: { children: ReactNode }) {
  return (
    <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-full border border-line-2 bg-ink-800/95 p-1 shadow-pop backdrop-blur-md animate-fade-in">
      {children}
    </div>
  );
}
