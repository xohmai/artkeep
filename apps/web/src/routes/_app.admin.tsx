import { createFileRoute } from "@tanstack/react-router";
import { AdminDenied, AdminLayout } from "@/components/admin/admin-layout";
import { useCurrentUser } from "@/lib/session";

export const Route = createFileRoute("/_app/admin")({
  component: AdminRoute,
});

/** 管理后台的入口：不是管理员就直接说明情况，不去加载里面的页面。 */
function AdminRoute() {
  const user = useCurrentUser();
  if (!user || user.role !== "admin") return <AdminDenied />;
  return <AdminLayout />;
}
