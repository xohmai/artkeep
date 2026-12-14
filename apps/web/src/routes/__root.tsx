import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { Ghost } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";

function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <EmptyState
        icon={Ghost}
        title="这个页面不存在"
        description="链接可能写错了，或者内容已经被删除。"
        actions={
          <Link to="/" className={buttonVariants()}>
            回到工件库
          </Link>
        }
      />
    </div>
  );
}

export const Route = createRootRoute({
  notFoundComponent: NotFound,
  component: () => (
    <>
      <Outlet />
      <Toaster />
    </>
  ),
});
