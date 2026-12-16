import { lazy, Suspense, useEffect, useState } from "react";
import { Link2, Lock, QrCode, ShieldCheck, Users } from "lucide-react";
import type { ArtifactDetail, ShareLink, Visibility } from "@/lib/types";
import { toast } from "sonner";
import { useCreateShare, useRevokeShare, useUpdateVisibility } from "@/api/queries";
import { useCurrentUser } from "@/lib/session";
import { shareStatus, shareUrl } from "@/lib/share";
import { formatExpiry, formatRelativeTime, cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChoiceGroup } from "@/components/choice-group";
import { Switch } from "@/components/switch";
import { CopyButton, useCopy } from "@/components/copy-button";

// 二维码库只在打开二维码时才下载
const QRCodeSVG = lazy(() => import("qrcode.react").then((module) => ({ default: module.QRCodeSVG })));

const WINDOWS = [
  { value: 1, label: "24 小时" },
  { value: 7, label: "7 天" },
  { value: 30, label: "30 天" },
  { value: null, label: "永久" },
] as const;

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: ArtifactDetail;
}

function newPassphrase() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/** 分享管理：团队内可见范围、已有的公开分享链接、新建链接（可选口令、有效期、能否下载）、随时撤回。 */
export function ShareDialog({ open, onOpenChange, detail }: ShareDialogProps) {
  const artifact = detail.artifact;
  const me = useCurrentUser();
  const canManage = me?.role === "admin" || me?.id === artifact.createdById;
  const create = useCreateShare(artifact.id);
  const revoke = useRevokeShare(artifact.id);
  const updateVisibility = useUpdateVisibility(artifact.id);
  const { copy } = useCopy();
  const [windowDays, setWindowDays] = useState<number | null>(7);
  const [withPassphrase, setWithPassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState(newPassphrase);
  const [allowDownload, setAllowDownload] = useState(true);
  const [fresh, setFresh] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<ShareLink | null>(null);

  // 每次打开都回到初始状态
  useEffect(() => {
    if (open) {
      setWindowDays(7);
      setWithPassphrase(false);
      setPassphrase(newPassphrase());
      setAllowDownload(true);
      setFresh(null);
    }
  }, [open]);

  const activeCount = detail.shares.filter((share) => shareStatus(share) === "active").length;

  const submit = () => {
    const secret = withPassphrase ? passphrase : null;
    create.mutate(
      { expiresDays: windowDays, passphrase: secret, allowDownload },
      {
        onSuccess: (share) => {
          setFresh(share.id);
          toast.success("分享链接已创建", { description: secret ? "把链接发给对方即可，口令请另行告知。" : "把链接发给对方即可。" });
        },
        onError: (error: Error) => toast.error(error.message || "分享链接没有创建成功"),
      },
    );
  };

  const isTeam = artifact.visibility === "team";

  const changeVisibility = (next: Visibility) => {
    if (next === artifact.visibility) return;
    updateVisibility.mutate(next, {
      onSuccess: () =>
        toast.success(next === "team" ? "已在团队中开放" : "已改为仅自己可见", {
          description: next === "team" ? "所有登录成员现在都可以查看这个工件。" : "现在只有创建者和管理员可见；已有公开分享链接不受影响。",
        }),
      onError: (error: Error) => toast.error(error.message || "可见范围没有修改成功"),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>分享与可见范围</DialogTitle>
          <DialogDescription className="break-words">管理「{artifact.title}」在团队内的可见范围，或创建免登录的公开分享链接。</DialogDescription>
        </DialogHeader>

        <section className="grid gap-2.5 rounded-lg border border-line bg-card/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-md border",
                  isTeam ? "border-info/30 bg-info/10 text-info" : "border-line-2 bg-ink-950/50 text-fg-2",
                )}
              >
                {isTeam ? <Users className="size-4" aria-hidden="true" /> : <Lock className="size-4" aria-hidden="true" />}
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">{isTeam ? "团队成员可见" : "仅自己可见"}</p>
                <p className="text-xs text-fg-3">
                  {isTeam
                    ? "站点内所有登录成员均可查看、评论、追加版本和分享。"
                    : "只有创建者和管理员可见；在团队中开放后其他同事才能看到。"}
                </p>
              </div>
            </div>
            {canManage && (
              <ChoiceGroup
                size="sm"
                aria-label="团队内可见范围"
                options={[
                  { value: "private", label: "仅自己" },
                  { value: "team", label: "团队开放" },
                ]}
                value={artifact.visibility}
                onChange={(next) => changeVisibility(next as Visibility)}
                disabled={updateVisibility.isPending}
              />
            )}
          </div>
        </section>

        {detail.shares.length > 0 && (
          <section className="grid gap-2">
            <div className="flex items-center gap-2 text-xs text-fg-3">
              <Link2 className="size-3.5" aria-hidden="true" />
              已有链接
              <span className="text-fg-4 tnum">
                {activeCount} 条生效 · 共 {detail.shares.length} 条
              </span>
            </div>
            <ul className="grid gap-2">
              {detail.shares.map((share) => {
                const status = shareStatus(share);
                const url = shareUrl(share);
                const creator = detail.authors[share.createdById]?.name ?? "已删除的成员";
                return (
                  <li
                    key={share.id}
                    className={cn(
                      "rounded-lg border p-3 transition-colors animate-pop-in",
                      status === "active" ? "border-line bg-card" : "border-line bg-card/50 opacity-75",
                      fresh === share.id && "border-copper-line bg-copper-wash/40 opacity-100",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={cn("size-2 shrink-0 rounded-full", status === "active" ? "bg-success" : status === "expired" ? "bg-copper-300" : "bg-fg-4")}
                        aria-hidden="true"
                      />
                      <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg-2">{url.replace(window.location.origin, "")}</code>
                      {status === "active" && <CopyButton value={url} withText variant="outline" />}
                      {status === "active" && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label="二维码" title="二维码">
                              <QrCode className="size-4" aria-hidden="true" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-auto p-4 text-center">
                            {/* 二维码一律画在白底上，深浅主题下手机都好扫 */}
                            <div className="mx-auto grid size-44 place-items-center rounded-lg bg-white p-2.5 text-ink-text">
                              <Suspense fallback={<div className="size-[156px] rounded-md bg-ink-950/10" aria-hidden="true" />}>
                                <QRCodeSVG value={url} size={156} level="M" title="分享链接的二维码" />
                              </Suspense>
                            </div>
                            <p className="mt-3 text-xs text-fg-3">手机扫码打开</p>
                            {share.hasPassphrase && <p className="mt-1 text-xs text-fg-4">这条链接需要口令，请另行告知对方。</p>}
                          </PopoverContent>
                        </Popover>
                      )}
                      {status === "active" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={revoke.isPending}
                          onClick={() => setPendingRevoke(share)}
                          className="text-fg-3 hover:bg-danger/10 hover:text-danger"
                        >
                          撤回
                        </Button>
                      )}
                      {status !== "active" && (
                        <Badge variant={status === "revoked" ? "muted" : "danger"}>{status === "revoked" ? "已撤回" : "已失效"}</Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-4 text-xs text-fg-4">
                      {/* 服务端只存口令的哈希，建好之后读不回来，所以这里只标明有没有口令 */}
                      {share.hasPassphrase ? (
                        <span className="inline-flex items-center gap-1 text-copper-text">
                          <Lock className="size-3" aria-hidden="true" />
                          带口令
                        </span>
                      ) : (
                        <span>无需口令</span>
                      )}
                      <span>{formatExpiry(share.expiresAt)}</span>
                      <span>{share.allowDownload ? "可下载" : "仅在线查看"}</span>
                      <span className="tnum">
                        访问 {share.visitCount} 次
                        {share.lastVisitedAt ? `，最近 ${formatRelativeTime(share.lastVisitedAt)}` : ""}
                      </span>
                      <span className="ml-auto">
                        {creator} · {formatRelativeTime(share.createdAt)}创建
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="grid gap-3 border-t border-line pt-4">
          <h3 className="text-[13px] font-medium text-fg-2">{detail.shares.length > 0 ? "再建一条公开分享链接" : "创建公开分享链接"}</h3>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="inline-flex items-center gap-3 text-[13px] text-fg-3">
              有效期
              <ChoiceGroup
                size="sm"
                aria-label="有效期"
                options={WINDOWS as unknown as { value: number | null; label: string }[]}
                value={windowDays}
                onChange={setWindowDays}
              />
            </label>
            <label className="inline-flex items-center gap-3 text-[13px] text-fg-3">
              口令
              <Switch checked={withPassphrase} onChange={setWithPassphrase} aria-label="需要口令" />
              {withPassphrase ? (
                <span className="inline-flex items-center gap-1.5">
                  <code className="rounded-[5px] border border-copper-line bg-copper-wash px-2 py-0.5 font-mono text-[13px] leading-5 text-copper-text-bright tnum">{passphrase}</code>
                  <button
                    type="button"
                    onClick={() => setPassphrase(newPassphrase())}
                    className="rounded-[5px] px-1.5 text-xs text-fg-3 outline-none hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
                  >
                    换一个
                  </button>
                </span>
              ) : (
                <span className="text-xs text-fg-4">不需要</span>
              )}
            </label>
            <label className="inline-flex items-center gap-3 text-[13px] text-fg-3">
              下载
              <Switch checked={allowDownload} onChange={setAllowDownload} aria-label="允许下载原件" />
              <span className="text-xs text-fg-4">{allowDownload ? "可以下载原件" : "只能在线查看"}</span>
            </label>
          </div>
          <p className="relative pl-5 text-xs leading-5 text-fg-4">
            <ShieldCheck className="absolute top-px left-0 size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
            拿到链接的人不用登录即可查看最新版本（即使工件设为仅自己可见也有效）。删除工件时会同时撤回其所有分享链接。
          </p>
        </section>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={(event) => {
              void copy(
                `${window.location.origin}/a/${artifact.id}`,
                () =>
                  toast.success("工件链接已复制", {
                    description: isTeam ? "团队成员登录后即可打开这条链接。" : "当前仅自己和管理员可见，在团队中开放后同事才能打开。",
                  }),
                event.currentTarget,
              );
            }}
          >
            {isTeam ? "复制团队链接" : "复制工件链接"}
          </Button>
          <Button onClick={submit} disabled={create.isPending}>
            {create.isPending ? "正在创建…" : detail.shares.length > 0 ? "再建一条" : "创建链接"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={pendingRevoke !== null} onOpenChange={(next) => !next && setPendingRevoke(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>撤回这条分享链接？</AlertDialogTitle>
            <AlertDialogDescription>
              撤回后，拿到链接的人立刻打不开。之后需要的话可以重新创建一条。
              {pendingRevoke?.visitCount ? ` 这条链接已经被访问过 ${pendingRevoke.visitCount} 次。` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>保留</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => {
                if (pendingRevoke) {
                  revoke.mutate(pendingRevoke.id, {
                    onSuccess: () => toast.success("链接已撤回"),
                    onError: (error: Error) => toast.error(error.message || "撤回失败"),
                  });
                }
                setPendingRevoke(null);
              }}
            >
              撤回
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
