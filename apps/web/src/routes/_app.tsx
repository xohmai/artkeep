import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { DropCatcher } from "@/components/drop-catcher";
import { ensureSession } from "@/lib/session";

export const Route = createFileRoute("/_app")({
  // 没登录就先去登录，登录后回到原来要去的页面。第一次打开页面时要先问一次服务端
  beforeLoad: async ({ location }) => {
    const session = await ensureSession();
    if (session.status !== "signed-in") {
      throw redirect({ to: "/login", search: { next: location.pathname + location.searchStr } });
    }
  },
  component: () => (
    <AppShell>
      <DropCatcher>
        <Outlet />
      </DropCatcher>
    </AppShell>
  ),
});
