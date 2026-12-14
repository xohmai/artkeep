import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { CloudUpload } from "lucide-react";
import { pendingUpload } from "@/lib/pending-upload";
import { filesFromDataTransfer } from "@/lib/drop";

/** 监听整个页面的拖拽：拖着文件进来时盖上「松手上传」的提示，松手后带着文件去发布页。 */
export function DropCatcher({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [depth, setDepth] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  // 发布页自己接管拖拽，这里不插手
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const onPublishPage = pathname === "/publish";

  useEffect(() => {
    const hasFiles = (event: DragEvent) => !onPublishPage && Array.from(event.dataTransfer?.types ?? []).includes("Files");

    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      window.clearTimeout(timer.current);
      setDepth((value) => value + 1);
    };
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // 拖出窗口时浏览器只发一次 leave，用延时归零更稳
      timer.current = window.setTimeout(() => setDepth(0), 60);
    };
    const drop = async (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDepth(0);
      if (!event.dataTransfer) return;
      const files = await filesFromDataTransfer(event.dataTransfer);
      if (files.length === 0) return;
      pendingUpload.set(files);
      void navigate({ to: "/publish" });
    };

    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [navigate, onPublishPage]);

  const active = depth > 0;

  return (
    <>
      {children}
      {active && (
        <div className="pointer-events-none fixed inset-0 z-[60] animate-fade-in bg-ink-950/80 backdrop-blur-sm" role="status" aria-live="polite">
          <div className="absolute inset-4 grid place-items-center rounded-2xl border-2 border-dashed border-copper-300/70 md:inset-6">
            <div className="flex flex-col items-center px-6 text-center">
              <div className="grid size-16 place-items-center rounded-2xl bg-copper-wash-2 text-copper-text [&_svg]:size-7">
                <CloudUpload strokeWidth={1.5} aria-hidden="true" />
              </div>
              <p className="mt-5 font-serif text-2xl font-semibold text-foreground">松手，上传成工件</p>
              <p className="mt-2 text-[13px] text-fg-2">文件或整个文件夹都可以，目录结构会保留</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

