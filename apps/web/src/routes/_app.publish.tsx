import { createFileRoute } from "@tanstack/react-router";
import { Ghost } from "lucide-react";
import { ApiError } from "@/api";
import { useArtifact } from "@/api/queries";
import { PublishPage } from "@/components/publish/publish-page";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";

export const Route = createFileRoute("/_app/publish")({
  // 带上 artifact 就是给这个工件追加版本
  validateSearch: (search: Record<string, unknown>): { artifact?: string } => ({
    artifact: typeof search.artifact === "string" && search.artifact.length > 0 ? search.artifact : undefined,
  }),
  component: PublishRoute,
});

function PublishRoute() {
  const { artifact } = Route.useSearch();
  const query = useArtifact(artifact ?? "");
  const target = query.data;

  if (artifact && query.isPending) return null;
  if (artifact && (!target || query.isError)) {
    return (
      <div className="grid flex-1 place-items-center px-6 py-16">
        <EmptyState
          icon={Ghost}
          title="要追加版本的工件不存在"
          description={query.error instanceof ApiError ? query.error.message : "它可能已经被删除。"}
          actions={
            <a href="/" className={buttonVariants({ variant: "outline" })}>
              回到工件库
            </a>
          }
        />
      </div>
    );
  }

  return <PublishPage key={artifact ?? "new"} target={target} />;
}
