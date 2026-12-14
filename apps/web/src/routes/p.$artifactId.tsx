/* 全屏网页预览页：地址栏保持干净的 /p/<工件 ID>，需要登录，不把带签名的内部预览地址暴露给用户。 */

import { useMemo } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { FileSearch, TriangleAlert } from "lucide-react";
import { ApiError } from "@/api";
import { useArtifact, usePreviewToken } from "@/api/queries";
import { previewFileUrl } from "@/lib/content";
import { ensureSession } from "@/lib/session";
import { useDocumentTitle } from "@/lib/use-document-title";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants, Button } from "@/components/ui/button";
import { HtmlViewer, ViewerError, ViewerSkeleton } from "@/components/viewers/misc-viewers";

interface PreviewSearch {
  v?: number;
  f?: string;
}

export const Route = createFileRoute("/p/$artifactId")({
  beforeLoad: async ({ location }) => {
    const session = await ensureSession();
    if (session.status !== "signed-in") {
      throw redirect({ to: "/login", search: { next: location.pathname + location.searchStr } });
    }
  },
  validateSearch: (search: Record<string, unknown>): PreviewSearch => ({
    v: typeof search.v === "number" && Number.isInteger(search.v) && search.v > 0 ? search.v : undefined,
    f: typeof search.f === "string" && search.f.length > 0 && !search.f.includes("..") ? search.f : undefined,
  }),
  component: FullscreenPreviewRoute,
});

function FullscreenPreviewRoute() {
  const { artifactId } = Route.useParams();
  const { v, f } = Route.useSearch();
  const artifactQuery = useArtifact(artifactId);
  const artifact = artifactQuery.data?.artifact;
  const version = useMemo(() => {
    const versions = artifact?.versions ?? [];
    if (versions.length === 0) return undefined;
    return (v !== undefined ? versions.find((item) => item.number === v) : undefined) ?? versions[versions.length - 1];
  }, [artifact, v]);
  const file = useMemo(() => {
    if (!version) return undefined;
    return (f ? version.files.find((item) => item.path === f) : undefined) ?? version.files.find((item) => item.path === version.mainPath) ?? version.files[0];
  }, [version, f]);

  const previewTarget = version && artifact ? { kind: "member" as const, artifactId: artifact.id, versionNumber: version.number } : null;
  const preview = usePreviewToken(previewTarget, Boolean(file?.kind === "html"));

  useDocumentTitle(artifact?.title);

  if (artifactQuery.isPending) {
    return (
      <div className="h-dvh w-screen bg-ink-950">
        <ViewerSkeleton />
      </div>
    );
  }

  if (artifactQuery.isError || !artifact || !version || !file) {
    const notFound = !artifact || !version || !file || (artifactQuery.error instanceof ApiError && artifactQuery.error.status === 404);
    return (
      <div className="grid h-dvh w-screen place-items-center bg-ink-950 px-6">
        <EmptyState
          icon={notFound ? FileSearch : TriangleAlert}
          title={notFound ? "找不到这个预览页面" : "预览加载失败"}
          description={notFound ? "工件或文件可能已被删除，或者链接不对。" : (artifactQuery.error?.message ?? "请稍后再试")}
          actions={
            notFound ? (
              <a href="/" className={buttonVariants()}>
                回到工件库
              </a>
            ) : (
              <Button onClick={() => void artifactQuery.refetch()}>重试</Button>
            )
          }
        />
      </div>
    );
  }

  if (file.kind !== "html") {
    return (
      <div className="grid h-dvh w-screen place-items-center bg-ink-950 px-6">
        <EmptyState
          icon={FileSearch}
          title="这个文件不是网页"
          description="全屏沙箱预览只用于 HTML 文件，请在工件详情页查看此文件。"
          actions={
            <a href={`/a/${encodeURIComponent(artifact.id)}`} className={buttonVariants()}>
              打开工件详情
            </a>
          }
        />
      </div>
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
