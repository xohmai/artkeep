/* 成员页：谁在库里、是什么角色、还能不能登录。 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Ellipsis, Search, ShieldCheck, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { Choice } from "@/components/choice-group";
import type { MemberWithStats, Role, UserStatus } from "@/lib/types";
import { toast } from "sonner";
import { useCreateMember, useMembers, useUpdateMember } from "@/api/queries";
import { useCurrentUser } from "@/lib/session";
import { UserAvatar } from "@/components/bits";
import { ChoiceGroup } from "@/components/choice-group";
import { CopyButton, useCopy } from "@/components/copy-button";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input, inputClass } from "@/components/ui/input";
import { cn, formatRelativeTime, randomId } from "@/lib/utils";
import { AdminPageHeader, RowSkeleton, TableCard } from "./admin-ui";

type StatusFilter = "all" | "active" | "disabled";

const STATUS_FILTERS: Choice<StatusFilter>[] = [
  { value: "all", label: "全部" },
  { value: "active", label: "在用" },
  { value: "disabled", label: "已停用" },
];

const ROLE_CHOICES: Choice<Role>[] = [
  { value: "member", label: "成员" },
  { value: "admin", label: "管理员" },
];

const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{2,19}$/;

export function MembersPage() {
  const me = useCurrentUser();
  const query = useMembers();
  const update = useUpdateMember();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [pendingDisable, setPendingDisable] = useState<MemberWithStats | null>(null);

  const members = query.data;
  const shown = useMemo(() => {
    if (!members) return [];
    const keyword = q.trim().toLowerCase();
    return members.filter(
      (member) =>
        (status === "all" || member.status === status) &&
        (!keyword || member.name.toLowerCase().includes(keyword) || member.handle.includes(keyword)),
    );
  }, [members, q, status]);

  const summary = useMemo(() => {
    if (!members) return null;
    return {
      total: members.length,
      admins: members.filter((member) => member.role === "admin" && member.status === "active").length,
      disabled: members.filter((member) => member.status === "disabled").length,
    };
  }, [members]);

  const patch = (member: MemberWithStats, changes: { role?: Role; status?: UserStatus }, message: string) =>
    update.mutate(
      { id: member.id, patch: changes },
      {
        onSuccess: () => toast.success(message),
        onError: (error: Error) => toast.error(error.message || "没有保存成功，请稍后再试"),
      },
    );

  const clearFilters = () => {
    setQ("");
    setStatus("all");
  };

  return (
    <div>
      <AdminPageHeader
        section="/admin/members"
        title="成员"
        description={
          summary
            ? `共 ${summary.total} 位成员，${summary.admins} 位管理员${summary.disabled ? `，${summary.disabled} 位已停用` : ""}。登录成员都能查阅库里的全部工件。`
            : undefined
        }
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <UserPlus aria-hidden="true" />
            添加成员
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
            placeholder="搜索姓名或用户名"
            aria-label="搜索成员"
            className={cn(inputClass, "pl-9 [&::-webkit-search-cancel-button]:hidden")}
          />
        </div>
        <ChoiceGroup size="sm" aria-label="按状态筛选" options={STATUS_FILTERS} value={status} onChange={setStatus} />
      </div>

      {query.isPending ? (
        <TableCard>
          <RowSkeleton rows={5} leading="avatar" />
        </TableCard>
      ) : query.isError ? (
        <TableCard>
          <EmptyState
            compact
            icon={Users}
            title="成员列表没有加载出来"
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
            icon={Users}
            title={members && members.length > 0 ? "没有匹配的成员" : "还没有其他成员"}
            description={members && members.length > 0 ? "换个关键词，或者把状态筛选放宽。" : "添加成员后，对方用你给的账号登录就能开始发布和查阅。"}
            actions={
              members && members.length > 0 ? (
                <Button variant="outline" onClick={clearFilters}>
                  清除筛选
                </Button>
              ) : undefined
            }
          />
        </TableCard>
      ) : (
        <TableCard>
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="text-xs text-fg-3">
                <th scope="col" className="w-[38%] py-2.5 pr-3 pl-4 font-medium">
                  成员
                </th>
                <th scope="col" className="py-2.5 pr-3 font-medium">
                  角色
                </th>
                <th scope="col" className="py-2.5 pr-3 font-medium">
                  状态
                </th>
                <th scope="col" className="hidden py-2.5 pr-3 font-medium sm:table-cell">
                  工件
                </th>
                <th scope="col" className="hidden py-2.5 pr-3 font-medium md:table-cell">
                  API 密钥
                </th>
                <th scope="col" className="hidden py-2.5 pr-3 font-medium lg:table-cell">
                  最近活跃
                </th>
                <th scope="col" className="py-2.5 pr-3">
                  <span className="sr-only">操作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((member) => {
                const self = member.id === me?.id;
                const active = member.status === "active";
                return (
                  <tr key={member.id} className="border-t border-line transition-colors duration-150 hover:bg-accent/55">
                    <td className="max-w-0 py-3 pr-3 pl-4">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={member.name} className={cn(!active && "opacity-60")} />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-[14px] leading-[1.45] font-medium text-foreground">
                            <span className="truncate">{member.name}</span>
                            {self && (
                              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                                我
                              </Badge>
                            )}
                          </p>
                          <p className="truncate font-mono text-xs text-fg-3">{member.handle}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      {member.role === "admin" ? (
                        <Badge className="border-copper-line bg-copper-wash text-copper-text">管理员</Badge>
                      ) : (
                        <span className="text-fg-3">成员</span>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span className={cn("inline-flex items-center gap-1.5 text-xs", active ? "text-fg-3" : "text-danger")}>
                        <span className={cn("size-1.5 rounded-full", active ? "bg-success" : "bg-danger")} aria-hidden="true" />
                        {active ? "正常" : "已停用"}
                      </span>
                    </td>
                    <td className="hidden py-3 pr-3 sm:table-cell">
                      {member.artifactCount > 0 ? (
                        <Link
                          to="/"
                          search={{ creator: member.id }}
                          className="tnum rounded text-fg-2 outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
                        >
                          {member.artifactCount} 个
                        </Link>
                      ) : (
                        <span className="text-fg-4">—</span>
                      )}
                    </td>
                    <td className="hidden py-3 pr-3 tnum md:table-cell">
                      {member.activeKeyCount > 0 ? <span className="text-fg-2">{member.activeKeyCount} 个在用</span> : <span className="text-fg-4">—</span>}
                    </td>
                    <td className="hidden py-3 pr-3 text-xs text-fg-3 tnum lg:table-cell">
                      {member.lastSeenAt ? (
                        formatRelativeTime(member.lastSeenAt)
                      ) : (
                        <span className="text-fg-4">从没登录过</span>
                      )}
                    </td>
                    <td className="py-2 pr-2 pl-2 text-right">
                      {self ? null : (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`${member.name} 的操作`} title="更多操作">
                              <Ellipsis className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            {member.role === "member" ? (
                              <DropdownMenuItem
                                disabled={!active}
                                onSelect={() => patch(member, { role: "admin" }, `已把「${member.name}」设为管理员`)}
                              >
                                <ShieldCheck />
                                设为管理员
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => patch(member, { role: "member" }, `已把「${member.name}」改为成员`)}>
                                <UserCheck />
                                改为成员
                              </DropdownMenuItem>
                            )}
                            {active ? (
                              <DropdownMenuItem variant="destructive" onSelect={() => setPendingDisable(member)}>
                                <UserX />
                                停用成员
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => patch(member, { status: "active" }, `已重新启用「${member.name}」`)}>
                                <UserCheck />
                                重新启用
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      <AddMemberDialog open={addOpen} onOpenChange={setAddOpen} />

      <AlertDialog open={pendingDisable !== null} onOpenChange={(next) => !next && setPendingDisable(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>停用「{pendingDisable?.name}」？</AlertDialogTitle>
            <AlertDialogDescription className="leading-6">
              停用后对方立刻无法登录，名下的 API 密钥也不能再用。已发布的工件和评论都会保留，之后可以随时重新启用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDisable) patch(pendingDisable, { status: "disabled" }, `已停用「${pendingDisable.name}」`);
                setPendingDisable(null);
              }}
            >
              停用成员
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** 添加成员：先填表，建好之后把账号信息再摆一次，方便复制给对方。 */
function AddMemberDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useCreateMember();
  const { copy } = useCopy();
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [password, setPassword] = useState(() => randomId(12));
  const [role, setRole] = useState<Role>("member");
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ name: string; handle: string; password: string; role: Role } | null>(null);

  // 每次打开都回到空表单
  useEffect(() => {
    if (!open) return;
    setName("");
    setHandle("");
    setPassword(randomId(12));
    setRole("member");
    setAttempted(false);
    setError(null);
    setFresh(null);
  }, [open]);

  const handleValue = handle.trim().toLowerCase();
  const errors = {
    name: !name.trim() ? "填一下姓名" : name.trim().length > 20 ? "姓名最多 20 个字" : null,
    handle: !handleValue ? "填一下用户名" : HANDLE_PATTERN.test(handleValue) ? null : "3 到 20 位小写字母、数字或连字符，以字母或数字开头",
    password: password.length < 8 ? "密码至少 8 位" : null,
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (errors.name || errors.handle || errors.password) return;
    create.mutate(
      { name: name.trim(), handle: handleValue, password, role },
      {
        onSuccess: (user) => setFresh({ name: user.name, handle: user.handle, password, role: user.role }),
        onError: (createError: Error) => setError(createError.message || "没有添加成功，请稍后再试"),
      },
    );
  };

  const credentials = fresh ? `Artkeep 账号\n用户名：${fresh.handle}\n初始密码：${fresh.password}` : "";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && create.isPending) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        {fresh ? (
          <>
            <DialogHeader>
              <DialogTitle>已添加「{fresh.name}」</DialogTitle>
              <DialogDescription>初始密码只在这里显示这一次，现在就复制给对方。</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 rounded-lg border border-line bg-ink-950/40 p-3.5 text-[13px]">
              <dt className="text-fg-3">用户名</dt>
              <dd className="truncate font-mono text-fg">{fresh.handle}</dd>
              <dt className="text-fg-3">初始密码</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <code className="truncate font-mono text-copper-text">{fresh.password}</code>
                <CopyButton value={fresh.password} label="复制密码" className="-ml-1" />
              </dd>
              <dt className="text-fg-3">角色</dt>
              <dd className="text-fg-2">{fresh.role === "admin" ? "管理员" : "成员"}</dd>
            </dl>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                完成
              </Button>
              <Button onClick={() => void copy(credentials, () => toast.success("账号信息已复制"))}>复制账号信息</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>添加成员</DialogTitle>
              <DialogDescription>建好账号后把用户名和初始密码告诉对方，对方登录后就能发布、查阅和分享。</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} noValidate className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="姓名" htmlFor="member-name" required error={attempted ? errors.name : null}>
                  <Input
                    id="member-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="比如：李明"
                    autoComplete="off"
                    maxLength={40}
                    aria-invalid={attempted && Boolean(errors.name)}
                  />
                </Field>
                <Field label="用户名" htmlFor="member-handle" required error={attempted ? errors.handle : null} hint="登录和 CLI 里用的名字">
                  <Input
                    id="member-handle"
                    value={handle}
                    onChange={(event) => setHandle(event.target.value)}
                    placeholder="liming"
                    autoComplete="off"
                    spellCheck={false}
                    className="font-mono"
                    aria-invalid={attempted && Boolean(errors.handle)}
                  />
                </Field>
              </div>
              <Field
                label="初始密码"
                htmlFor="member-password"
                required
                error={attempted ? errors.password : null}
                hint="可以直接用随机生成的这个"
                trailing={
                  <button
                    type="button"
                    onClick={() => setPassword(randomId(12))}
                    className="rounded text-xs text-copper-text outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
                  >
                    换一个
                  </button>
                }
              >
                <div className="flex gap-2">
                  <Input
                    id="member-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="font-mono"
                    aria-invalid={attempted && Boolean(errors.password)}
                  />
                  <CopyButton value={password} label="复制密码" variant="outline" size="icon" />
                </div>
              </Field>
              <Field label="角色" hint="管理员还能管理成员、API 密钥和系统设置。">
                <ChoiceGroup options={ROLE_CHOICES} value={role} onChange={setRole} />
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
                  {create.isPending ? "正在添加…" : "添加成员"}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
