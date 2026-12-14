import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Ghost } from "lucide-react";
import { ApiError } from "@/api";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { ArtifactPage, type ArtifactView } from "@/components/detail/artifact-page";

/** 路由出错时统一的样子：找不到就是不存在，其它错误给出重试。 */
export function RouteError({ error, reset: _reset }: { error: unknown; reset: () => void }) {
  const notFound = error instanceof ApiError && error.status === 404;
  return (
    <div className="grid flex-1 place-items-center px-6 py-16">
      <EmptyState
        icon={Ghost}
        title={notFound ? "这个页面不存在" : "页面出了一点问题"}
        description={notFound ? "内容可能已经被删除，或者链接不对。" : error instanceof Error ? error.message : "请稍后再试"}
        actions={
          <a href="/" className={buttonVariants({ variant: notFound ? "default" : "outline" })}>
            {notFound ? "回到工件库" : "回到工件库重试"}
          </a>
        }
      />
    </div>
  );
}

export const Route = createFileRoute("/_app/a/$artifactId")({
  // v 固定看某个版本，f 指定打开的文件；都不填就是最新版本的主文件
  validateSearch: (search: Record<string, unknown>): ArtifactView => ({
    v: typeof search.v === "number" && Number.isInteger(search.v) && search.v > 0 ? search.v : undefined,
    f: typeof search.f === "string" && search.f.length > 0 && !search.f.includes("..") ? search.f : undefined,
  }),
  errorComponent: RouteError,
  component: ArtifactRoute,
});

function ArtifactRoute() {
  const { artifactId } = Route.useParams();
  const view = Route.useSearch();
  const navigate = useNavigate();
  return (
    <ArtifactPage
      artifactId={artifactId}
      view={view}
      onViewChange={(patch) =>
        void navigate({
          from: Route.fullPath,
          to: "/a/$artifactId",
          params: { artifactId },
          search: (prev) => ({ ...prev, ...patch }),
          replace: true,
        })
      }
    />
  );
}
