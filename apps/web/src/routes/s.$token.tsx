import { createFileRoute } from "@tanstack/react-router";
import { SharePage } from "@/components/share/share-page";

export const Route = createFileRoute("/s/$token")({
  // 不在 _app 下面：拿到链接的人不用登录
  component: ShareRoute,
});

function ShareRoute() {
  const { token } = Route.useParams();
  return <SharePage token={token} />;
}
