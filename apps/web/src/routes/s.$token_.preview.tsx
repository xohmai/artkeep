/* 公开分享的全屏网页预览页：地址栏保持 /s/<分享令牌>/preview，沿用分享页的口令和撤回校验。 */

import { createFileRoute } from "@tanstack/react-router";
import { SharePage } from "@/components/share/share-page";

export const Route = createFileRoute("/s/$token_/preview")({
  validateSearch: (search: Record<string, unknown>): { f?: string } => ({
    f: typeof search.f === "string" && search.f.length > 0 && !search.f.includes("..") ? search.f : undefined,
  }),
  component: SharedPreviewRoute,
});

function SharedPreviewRoute() {
  const { token } = Route.useParams();
  const { f } = Route.useSearch();
  return <SharePage token={token} fullscreen fullscreenPath={f} />;
}
