/* API 密钥页：给 CLI、MCP 和脚本用的长期凭证。密钥明文只在创建时出现一次。 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowUpRight, Ban, BookOpen, Check, KeyRound, MessageSquare, Plus, Search, Upload, type LucideIcon } from "lucide-react";
import type { Choice } from "@/components/choice-group";
import type { ApiKey, ApiKeyScope } from "@/lib/types";
import { toast } from "sonner";
import { useApiKeys, useCreateApiKey, useMembers, useRevokeApiKey } from "@/api/queries";
import { UserAvatar } from "@/components/bits";
import { ChoiceGroup } from "@/components/choice-group";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { Field } from "@/components/field";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, inputClass } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LINKS } from "@/lib/links";
import { cn, formatExpiry, formatRelativeTime } from "@/lib/utils";
import { AdminPageHeader, TableCard } from "./admin-ui";

type KeyFilter = "all" | "active" | "expired" | "revoked";

const FILTERS: Choice<KeyFilter>[] = [
  { value: "all", label: "全部" },
  { value: "active", label: "生效中" },
  { value: "expired", label: "已过期" },
  { value: "revoked", label: "已吊销" },
];

const EXPIRY_CHOICES: Choice<number | null>[] = [
  { value: 30, label: "30 天" },
  { value: 90, label: "90 天" },
  { value: 365, label: "1 年" },
  { value: null, label: "永久" },
];

const SCOPES: { value: ApiKeyScope; label: string; description: string; icon: LucideIcon }[] = [
  { value: "publish", label: "发布", description: "新建工件、追加版本", icon: Upload },
  { value: "read", label: "读取", description: "读取工件和文件内容", icon: BookOpen },
  { value: "comment", label: "写评论", description: "以 agent 的身份留言", icon: MessageSquare },
];

type KeyState = Exclude<KeyFilter, "all">;

function keyState(key: ApiKey): KeyState {
  if (key.revokedAt !== null) return "revoked";
  if (key.expiresAt !== null && key.expiresAt <= Date.now()) return "expired";
  return "active";
}

export function KeysPage() {
  const query = useApiKeys();
  const members = useMembers();
  const revoke = useRevokeApiKey();
  const [filter, setFilter] = useState<KeyFilter>("all");
  const [ownerId, setOwnerId] = useState<string>("all");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<ApiKey | null>(null);

  const ownerOf = useMemo(() => {
    const map = new Map<string, { name: string; disabled: boolean }>();
    members.data?.forEach((member) => map.set(member.id, { name: member.name, disabled: member.status !== "active" }));
    return map;
  }, [members.data]);

  const shown = useMemo(() => {
    const keys = query.data ?? [];
    const keyword = q.trim().toLowerCase();
    return keys.filter((key) => {
      if (filter !== "all" && keyState(key) !== filter) return false;
      if (ownerId !== "all" && key.ownerId !== ownerId) return false;
      if (keyword && !`${key.name} ${key.prefix} ${ownerOf.get(key.ownerId)?.name ?? ""}`.toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [query.data, filter, ownerId, q, ownerOf]);

  const counts = useMemo(() => {
    const out = { all: 0, active: 0, expired: 0, revoked: 0 } as Record<KeyFilter, number>;
    for (const key of query.data ?? []) {
      out.all += 1;
      out[keyState(key)] += 1;
    }
    return out;
  }, [query.data]);

  const owners = (members.data ?? []).filter((member) => member.status === "active");

  return (
    <div>
      <AdminPageHeader
        section="/admin/keys"
        title="API 密钥"
        description="给 CLI、MCP 和脚本用的长期凭证。密钥只在创建时显示一次，泄露了就吊销重建。"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" />
            创建密钥
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索名称、所有者或密钥开头"
            aria-label="搜索密钥"
            className={cn(inputClass, "pl-9 [&::-webkit-search-cancel-button]:hidden")}
          />
        </div>
        <Select value={ownerId} onValueChange={setOwnerId}>
          <SelectTrigger aria-label="按所有者筛选" size="sm" className={cn("w-40", ownerId === "all" && "text-fg-3")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部成员</SelectItem>
            {members.data?.map((member) => (
              <SelectItem key={member.id} value={member.id}>
                {member.name} · {member.handle}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="flex-1" />
        <div role="tablist" aria-label="按状态筛选" className="flex gap-1 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((option) => {
            const active = filter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(option.value)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                  active ? "bg-accent font-medium text-foreground" : "text-fg-3 hover:bg-accent/60 hover:text-fg-2",
                )}
              >
                {option.label}
                <span className="tnum text-xs text-fg-4">{counts[option.value]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {query.isPending ? (
        <TableCard>
          <div className="space-y-0">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-4 border-t border-line px-4 py-4 first:border-t-0">
                <div className="h-9 w-9 animate-pulse rounded-lg bg-ink-750" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-40 animate-pulse rounded bg-ink-750" />
                  <div className="h-3 w-64 animate-pulse rounded bg-ink-750" />
                </div>
              </div>
            ))}
          </div>
        </TableCard>
      ) : query.isError ? (
        <TableCard>
          <EmptyState
            compact
            icon={KeyRound}
            title="密钥列表没有加载出来"
            description="稍后再试一次。"
            actions={
              <Button variant="outline" onClick={() => void query.refetch()}>
                重试
              </Button>
            }
          />
        </TableCard>
      ) : shown.length === 0 ? (
        <TableCard>
          <EmptyState
            compact
            icon={KeyRound}
            title={counts.all > 0 ? "没有匹配的密钥" : "还没有 API 密钥"}
            description={counts.all > 0 ? "换个关键词，或者把筛选放宽。" : "让 agent 或脚本自动发布时，给它们单独建一把密钥，权限只给够用的那几项。"}
            actions={
              counts.all > 0 ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQ("");
                    setFilter("all");
                    setOwnerId("all");
                  }}
                >
                  清除筛选
                </Button>
              ) : undefined
            }
          />
        </TableCard>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-line bg-card shadow-card">
          {shown.map((key) => {
            const state = keyState(key);
            const owner = ownerOf.get(key.ownerId);
            const ownerDisabled = state === "active" && owner?.disabled === true;
            return (
              <li key={key.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3.5 transition-colors duration-150 hover:bg-accent/55 first:border-t-0">
                <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-copper-line/60 bg-copper-wash text-copper-text">
                  <KeyRound className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("text-[14px] leading-[1.45] font-medium", state === "active" ? "text-foreground" : "text-fg-3")}>{key.name}</span>
                    {state === "active" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-fg-3">
                        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                        {ownerDisabled ? "暂不可用" : "生效中"}
                      </span>
                    ) : (
                      <Badge variant="muted">{state === "expired" ? "已过期" : "已吊销"}</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-xs text-fg-3">
                    <span className="shrink-0">{key.prefix}</span>
                    <span className="font-sans text-fg-4" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-sans">
                      <UserAvatar name={owner?.name ?? "?"} size="sm" className="size-4 text-[9px]" />
                      <span className="truncate">{owner?.name ?? "已删除的成员"}</span>
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-3">
                    <span className="inline-flex flex-wrap gap-1">
                      {SCOPES.filter((scope) => key.scopes.includes(scope.value)).map((scope) => (
                        <Badge key={scope.value} variant={state === "active" ? "copper" : "outline"} className="h-5 px-1.5 font-sans text-[11px]">
                          {scope.label}
                        </Badge>
                      ))}
                    </span>
                    <span className="tnum">有效期：{formatExpiry(key.expiresAt)}</span>
                    <span className="tnum">{key.lastUsedAt ? `最近使用：${formatRelativeTime(key.lastUsedAt)}` : "还没用过"}</span>
                    {ownerDisabled && <span className="text-danger">所有者已停用，这把密钥不能用</span>}
                  </div>
                </div>
                {state === "active" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={revoke.isPending}
                    onClick={() => setPendingRevoke(key)}
                    className="text-fg-3 hover:bg-danger/10 hover:text-danger"
                  >
                    <Ban aria-hidden="true" />
                    吊销
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <CreateKeyDialog open={createOpen} onOpenChange={setCreateOpen} owners={owners} />

      <AlertDialog open={pendingRevoke !== null} onOpenChange={(next) => !next && setPendingRevoke(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>吊销「{pendingRevoke?.name}」？</AlertDialogTitle>
            <AlertDialogDescription className="leading-6">
              用这把密钥的脚本和 agent 会立刻失效，无法恢复。之后还需要的话，重新创建一把。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>保留</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingRevoke) {
                  revoke.mutate(pendingRevoke.id, {
                    onSuccess: () => toast.success(`已吊销「${pendingRevoke.name}」`),
                    onError: (error: Error) => toast.error(error.message || "吊销没有成功，请稍后再试"),
                  });
                }
                setPendingRevoke(null);
              }}
            >
              吊销
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface Owner {
  id: string;
  name: string;
  handle: string;
}

/** 创建密钥：填完之后切到「只显示一次」的明文页。 */
function CreateKeyDialog({ open, onOpenChange, owners }: { open: boolean; onOpenChange: (open: boolean) => void; owners: Owner[] }) {
  const create = useCreateApiKey();
  const [name, setName] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>(["publish", "read"]);
  const [days, setDays] = useState<number | null>(90);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setOwnerId("");
    setScopes(["publish", "read"]);
    setDays(90);
    setAttempted(false);
    setError(null);
    setSecret(null);
  }, [open]);

  const toggleScope = (scope: ApiKeyScope) =>
    setScopes((current) => (current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]));

  const errors = {
    name: !name.trim() ? "填一下用途" : name.trim().length > 30 ? "名称最多 30 个字" : null,
    owner: !ownerId ? "选一位所有者" : null,
    scopes: scopes.length === 0 ? "至少选一项权限" : null,
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (errors.name || errors.owner || errors.scopes) return;
    create.mutate(
      { name: name.trim(), ownerId, scopes, expiresDays: days },
      {
        onSuccess: (result) => setSecret({ name: result.key.name, secret: result.secret }),
        onError: (createError: Error) => setError(createError.message || "没有创建成功，请稍后再试"),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && create.isPending) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        {secret ? (
          <>
            <DialogHeader>
              <DialogTitle>密钥已创建</DialogTitle>
              <DialogDescription>「{secret.name}」的密钥明文只显示这一次，关掉之后再也看不到。</DialogDescription>
            </DialogHeader>
            <div className="grid min-w-0 gap-3 [&>*]:min-w-0">
              <div className="flex min-w-0 items-center gap-2 rounded-lg border border-copper-line bg-copper-wash/50 px-3 py-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-copper-text-bright">{secret.secret}</code>
                <CopyButton value={secret.secret} label="复制密钥" variant="outline" size="icon" className="shrink-0" />
              </div>
              <p className="text-xs leading-5 text-fg-3">
                在终端通过 CLI 登录（或设为 ARTKEEP_TOKEN 环境变量），详见{" "}
                <a
                  href={LINKS.cliGuide}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 rounded text-copper-text outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  CLI 与 MCP 接入指南
                  <ArrowUpRight className="size-3" aria-hidden="true" />
                </a>
                ：
              </p>
              <div className="flex min-w-0 items-center gap-2 rounded-md border border-line bg-ink-950/60 px-3 py-2">
                <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs leading-6 text-fg-2 whitespace-nowrap">
                  {`artkeep login --server ${window.location.origin} --token ${secret.secret}`}
                </code>
                <CopyButton
                  value={`artkeep login --server ${window.location.origin} --token ${secret.secret}`}
                  label="复制登录命令"
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0"
                />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>我已保存，完成</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>创建密钥</DialogTitle>
              <DialogDescription>一个用途一把密钥，权限只给够用的那几项，不用了就吊销。</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} noValidate className="grid gap-4">
              <Field label="用途" htmlFor="key-name" required error={attempted ? errors.name : null} hint="比如：周报机器人、部署脚本">
                <Input
                  id="key-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="这把密钥给谁用、做什么"
                  autoComplete="off"
                  maxLength={40}
                  aria-invalid={attempted && Boolean(errors.name)}
                />
              </Field>
              <Field label="所有者" required error={attempted ? errors.owner : null} hint="密钥以这个成员的身份操作，操作记录也记在对方名下。">
                <Select value={ownerId} onValueChange={setOwnerId}>
                  <SelectTrigger aria-label="所有者" className={cn("w-full", !ownerId && "text-fg-4")}>
                    <SelectValue placeholder="选一位成员" />
                  </SelectTrigger>
                  <SelectContent>
                    {owners.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.name} · {member.handle}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="权限" required error={attempted ? errors.scopes : null}>
                <div className="grid gap-2 sm:grid-cols-3">
                  {SCOPES.map((scope) => {
                    const checked = scopes.includes(scope.value);
                    return (
                      <button
                        key={scope.value}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleScope(scope.value)}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border p-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                          checked ? "border-copper-line bg-copper-wash/60" : "border-line-2 hover:border-line-3",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border",
                            checked ? "border-copper-300 bg-copper-300 text-ink-text" : "border-line-3 bg-transparent",
                          )}
                          aria-hidden="true"
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <span className="min-w-0">
                          <span className={cn("block text-[13px] leading-5 font-medium", checked ? "text-foreground" : "text-fg-2")}>
                            {scope.label}
                          </span>
                          <span className="block text-xs leading-5 text-fg-3">{scope.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="有效期">
                <ChoiceGroup options={EXPIRY_CHOICES} value={days} onChange={setDays} aria-label="有效期" />
              </Field>
              {error && (
                <p role="alert" className="text-xs text-danger">
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  取消
                </Button>
                <Button type="submit" disabled={create.isPending}>
                  {create.isPending ? "正在创建…" : "创建密钥"}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
