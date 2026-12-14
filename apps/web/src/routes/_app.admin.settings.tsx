import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AdminPageSkeleton } from "@/components/admin/admin-ui";

// 管理页只有管理员用：按路由拆开，不占普通成员的首屏包
const SettingsPage = lazy(() => import("@/components/admin/settings-page").then((module) => ({ default: module.SettingsPage })));

export const Route = createFileRoute("/_app/admin/settings")({
  component: () => (
    <Suspense fallback={<AdminPageSkeleton section="/admin/settings" />}>
      <SettingsPage />
    </Suspense>
  ),
});
