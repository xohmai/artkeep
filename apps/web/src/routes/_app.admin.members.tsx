import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AdminPageSkeleton } from "@/components/admin/admin-ui";

// 管理页只有管理员用：按路由拆开，不占普通成员的首屏包
const MembersPage = lazy(() => import("@/components/admin/members-page").then((module) => ({ default: module.MembersPage })));

export const Route = createFileRoute("/_app/admin/members")({
  component: () => (
    <Suspense fallback={<AdminPageSkeleton section="/admin/members" />}>
      <MembersPage />
    </Suspense>
  ),
});
