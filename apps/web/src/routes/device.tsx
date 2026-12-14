import { createFileRoute, redirect } from "@tanstack/react-router";
import { DevicePage } from "@/components/device-page";
import { ensureSession } from "@/lib/session";

export const Route = createFileRoute("/device")({
  validateSearch: (search: Record<string, unknown>): { code: string } => ({
    code: typeof search.code === "string" ? search.code.trim() : "",
  }),
  // 要先登录才能确认。登录之后回到这一页
  beforeLoad: async ({ search }) => {
    if ((await ensureSession()).status !== "signed-in") {
      throw redirect({ to: "/login", search: { next: `/device?code=${encodeURIComponent(search.code)}` } });
    }
  },
  component: DeviceRoute,
});

function DeviceRoute() {
  const { code } = Route.useSearch();
  return <DevicePage code={code} />;
}
