import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { LoginPage } from "@/components/login-page";
import { ensureSession } from "@/lib/session";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => ({
    next: typeof search.next === "string" && search.next.startsWith("/") && !search.next.startsWith("//") ? search.next : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if ((await ensureSession()).status === "signed-in") throw redirect({ href: search.next ?? "/" });
  },
  component: LoginRoute,
});

function LoginRoute() {
  const router = useRouter();
  const { next } = Route.useSearch();
  return <LoginPage next={next} onDone={(href) => void router.navigate({ href })} />;
}
