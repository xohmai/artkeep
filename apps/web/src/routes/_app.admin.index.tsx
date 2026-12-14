import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/")({
  // 进管理后台默认先看成员
  beforeLoad: () => {
    throw redirect({ to: "/admin/members", replace: true });
  },
});
