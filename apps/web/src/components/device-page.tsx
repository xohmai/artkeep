/* CLI 登录的授权页：终端里运行 artkeep login 之后，用户被带到这里核对并同意。
   同意之后，那一端会以这个成员的身份发布、读取和评论。 */

import { useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, CircleX, KeyRound, LoaderCircle, ShieldCheck, XCircle, type LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { ApiError } from "@/api";
import { toast } from "sonner";
import { useDecideDevice, useDevice } from "@/api/queries";
import { useCurrentUser } from "@/lib/session";
import { formatRelativeTime } from "@/lib/utils";
import { useDocumentTitle } from "@/lib/use-document-title";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Outcome = "approved" | "denied";

const ICON_TONE = {
  copper: "border-copper-line bg-copper-wash text-copper-text",
  success: "border-success/40 bg-success/10 text-success",
  muted: "border-line bg-secondary text-fg-3",
  danger: "border-danger/40 bg-danger/10 text-danger",
};

function Card({ icon: Icon, tone, title, children }: { icon: LucideIcon; tone: keyof typeof ICON_TONE; title: string; children: ReactNode }) {
  return (
    <div className="w-full max-w-sm rounded-xl border border-line bg-card p-6 shadow-card animate-rise-in">
      <div className={`grid size-12 place-items-center rounded-xl border [&_svg]:size-5 ${ICON_TONE[tone]}`}>
        <Icon strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h1 className="mt-5 font-serif text-xl leading-7 font-semibold text-foreground">{title}</h1>
      <div className="mt-2 text-[13px] leading-6 text-fg-3">{children}</div>
    </div>
  );
}

const Again = () => (
  <>
    回到终端重新运行 <code className="rounded-[4px] bg-ink-950/60 px-1 font-mono text-fg-2">artkeep login</code>，拿一个新的码。
  </>
);

export function DevicePage({ code }: { code: string }) {
  const query = useDevice(code);
  const decide = useDecideDevice(code);
  const me = useCurrentUser();
  // 同意或拒绝之后登录请求就被 CLI 取走了，之后不再去问服务端，用本地记下的结果
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const info = query.data;

  useDocumentTitle(code && !outcome ? "确认 CLI 登录" : "CLI 登录");

  const name = me ? `你（${me.name}）` : "你";

  const submit = (approve: boolean) =>
    decide.mutate(approve, {
      onSuccess: () => setOutcome(approve ? "approved" : "denied"),
      onError: (error: Error) => {
        toast.error(error.message || "没有成功，请稍后再试");
        // 多半是码过期了，或者已经被处理过：按服务端的说法更新这一页
        void query.refetch();
      },
    });

  let body: ReactNode;

  if (!code) {
    body = (
      <Card icon={CircleAlert} tone="danger" title="链接里没有登录码">
        <Again />
      </Card>
    );
  } else if (query.isError) {
    const expired = query.error instanceof ApiError && query.error.status === 410;
    body = (
      <Card icon={XCircle} tone="danger" title={expired ? "这个登录码已经过期" : "这个登录请求处理不了"}>
        <p>{(expired ? "登录码 10 分钟内有效，这个已经过期了。" : query.error instanceof Error ? query.error.message : "请稍后再试。")}</p>
        <p className="mt-2">
          <Again />
        </p>
      </Card>
    );
  } else if (!info) {
    body = (
      <div className="w-full max-w-sm rounded-xl border border-line bg-card p-6 shadow-card" aria-busy="true" aria-label="正在加载">
        <Skeleton className="size-12 rounded-xl" />
        <Skeleton className="mt-5 h-6 w-56 max-w-full" />
        <Skeleton className="mt-4 h-4 w-64 max-w-full" />
        <Skeleton className="mt-2 h-4 w-48 max-w-full" />
        <Skeleton className="mt-6 h-11 w-full" />
        <div className="mt-3 flex gap-3">
          <Skeleton className="h-10 flex-1" />
          <Skeleton className="h-10 flex-1" />
        </div>
      </div>
    );
  } else if (outcome === "approved" || info.status === "approved") {
    body = (
      <Card icon={CheckCircle2} tone="success" title="已经同意这次登录">
        <p>回到终端，artkeep 会自动完成登录。给那一端的密钥以{name}的身份工作，可以在「管理后台 → API 密钥」里看到和吊销。</p>
      </Card>
    );
  } else if (outcome === "denied" || info.status === "denied") {
    body = (
      <Card icon={CircleX} tone="muted" title="已经拒绝这次登录">
        <p>终端里的登录没有完成，没有发出任何密钥。</p>
        <p className="mt-2">
          <Again />
        </p>
      </Card>
    );
  } else if (info.status === "expired") {
    body = (
      <Card icon={XCircle} tone="danger" title="这个登录码已经过期">
        <p>登录码 10 分钟内有效，这个已经过期了。</p>
        <p className="mt-2">
          <Again />
        </p>
      </Card>
    );
  } else {
    body = (
      <Card icon={KeyRound} tone="copper" title="有一台设备请求登录 Artkeep">
        <p>
          <span className="font-medium text-fg-2">{info.clientName}</span> 在{formatRelativeTime(info.createdAt)}发起了登录。和终端里显示的码核对一下：
        </p>
        <p className="mt-4 rounded-lg border border-copper-line bg-copper-wash/60 py-3 text-center font-mono text-[28px] leading-8 font-semibold tracking-[0.12em] text-copper-text-bright">
          {info.userCode}
        </p>
        <p className="mt-4">同意后，那一端会以{name}的身份发布、读取工件和写评论，一年内有效。</p>
        <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-fg-4">
          <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          只在你自己的终端里运行过 artkeep login 时才同意。不是你发起的，就拒绝。
        </p>
        <div className="mt-6 flex gap-3">
          <Button variant="outline" className="flex-1" disabled={decide.isPending} onClick={() => submit(false)}>
            拒绝
          </Button>
          <Button className="flex-1" disabled={decide.isPending} onClick={() => submit(true)}>
            {decide.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            同意登录
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr]">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 lg:px-6">
        <Link to="/" aria-label="Artkeep" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          <Brand />
        </Link>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      <main className="grid place-items-center overflow-auto px-6 py-12">{body}</main>
    </div>
  );
}
