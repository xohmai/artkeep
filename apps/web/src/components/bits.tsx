import type { ReactNode } from "react";
import { Bot, CloudUpload, Lock, Terminal, Users } from "lucide-react";
import type { FileKind, PublishSource, Visibility } from "@/lib/types";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { FILE_KINDS } from "@/lib/file-kind";
import { cn } from "@/lib/utils";

/** 版本号：等宽字体小标签，默认铜琥珀色，muted 时用柔和中性色 */
export function VersionBadge({
  n,
  muted,
  className,
  size = "default",
}: {
  n: number;
  muted?: boolean;
  className?: string;
  size?: "sm" | "default";
}) {
  return (
    <Badge variant={muted ? "outline" : "copper"} className={cn("font-mono", size === "sm" && "px-1.5 text-[11px] leading-[18px]", className)}>
      v{n}
    </Badge>
  );
}

export const SOURCE_LABEL: Record<PublishSource, string> = { cli: "CLI", mcp: "MCP", web: "网页" };

/** 可见范围徽章：私密用锁图标，团队开放用成员图标 */
export function VisibilityBadge({
  visibility,
  foreignPrivate,
  className,
  size = "default",
}: {
  visibility: Visibility;
  /** 管理员查看其他成员的私密工件时标出来 */
  foreignPrivate?: boolean;
  className?: string;
  size?: "sm" | "default";
}) {
  const isPrivate = visibility === "private";
  const Icon = isPrivate ? Lock : Users;
  const label = isPrivate ? (foreignPrivate ? "他人私密" : "仅自己可见") : "团队可见";
  const title = isPrivate
    ? foreignPrivate
      ? "其他成员的私密工件，仅创建者和管理员可见"
      : "仅创建者和管理员可见"
    : "站点内所有登录成员均可查看";
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-sm border font-sans leading-none",
        size === "sm" ? "h-5 px-1.5 text-[11px]" : "h-6 px-2 text-xs",
        isPrivate
          ? foreignPrivate
            ? "border-copper-line/70 bg-copper-wash text-copper-text"
            : "border-line-2 bg-secondary/80 text-fg-2"
          : "border-info/25 bg-info/10 text-info",
        className,
      )}
    >
      <Icon className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

/** 发布入口：CLI 和 MCP 来自 agent，用铜琥珀色；网页上传用中性色。 */
export function SourceTag({ source, className, iconOnly }: { source: PublishSource; className?: string; iconOnly?: boolean }) {
  const Icon = source === "cli" ? Terminal : source === "mcp" ? Bot : CloudUpload;
  return (
    <span
      title={`${SOURCE_LABEL[source]} 发布`}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 font-mono text-[11px] leading-none",
        source === "web" ? "bg-secondary text-fg-3" : "bg-copper-wash text-copper-text",
        iconOnly && "w-5 justify-center px-0",
        className,
      )}
    >
      <Icon className="size-3" strokeWidth={2} aria-hidden="true" />
      {!iconOnly && SOURCE_LABEL[source]}
    </span>
  );
}

export function TagChip({
  name,
  onClick,
  onRemove,
  active,
  className,
}: {
  name: string;
  onClick?: () => void;
  onRemove?: () => void;
  active?: boolean;
  className?: string;
}) {
  const base = "inline-flex h-6 max-w-full items-center gap-1 truncate rounded-full border px-2 text-xs leading-none";
  const look = active
    ? "border-copper-line bg-copper-wash text-copper-text-bright"
    : "border-line-2 text-fg-3 hover:border-copper-line hover:text-fg-2";
  if (onClick || onRemove) {
    return (
      <span className={cn(base, look, "transition-colors", className)}>
        {onClick && (
          <button type="button" onClick={onClick} className="max-w-48 truncate outline-none focus-visible:underline">
            {name}
          </button>
        )}
        {!onClick && <span className="max-w-48 truncate">{name}</span>}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`移除标签 ${name}`}
            className="-mr-1 grid size-4 place-items-center rounded-full outline-none hover:bg-copper-wash-2 focus-visible:ring-2 focus-visible:ring-ring"
          >
            ×
          </button>
        )}
      </span>
    );
  }
  return <span className={cn(base, look, className)}>{name}</span>;
}

/** 名字首字当头像；agent 用图标。 */
export function UserAvatar({
  name,
  agent,
  size = "default",
  className,
}: {
  name: string;
  agent?: boolean;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  return (
    <Avatar size={size} className={cn("border border-copper-line/60", agent && "border-info/30 bg-info/10", className)}>
      <AvatarFallback className={cn(agent && "bg-transparent text-info")}>
        {agent ? <Bot className="size-[1.15em]" strokeWidth={1.9} aria-hidden="true" /> : name.slice(0, 1)}
      </AvatarFallback>
    </Avatar>
  );
}

export function UserChip({
  name,
  agent,
  className,
  suffix,
  size = "sm",
}: {
  name: string;
  agent?: boolean;
  className?: string;
  suffix?: ReactNode;
  size?: "sm" | "default";
}) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-[13px] text-fg-2", className)}>
      <UserAvatar name={name} agent={agent} size={size} />
      <span className="truncate">{agent ? `${name}的 agent` : name}</span>
      {suffix}
    </span>
  );
}

/** 元信息行里的小圆点分隔符 */
export function Dot({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-[3px] shrink-0 rounded-full bg-fg-4", className)} />;
}

export function KindLabel({ kind, className }: { kind: FileKind; className?: string }) {
  return <span className={cn("text-xs text-fg-3", className)}>{FILE_KINDS[kind]?.label ?? "文件"}</span>;
}

/** 左侧栏里的小标题 */
export function SideTitle({ children, extra, className }: { children: ReactNode; extra?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex h-9 items-center justify-between gap-2 px-3", className)}>
      <h3 className="text-xs font-medium tracking-[0.08em] text-fg-3 select-none">{children}</h3>
      {extra}
    </div>
  );
}
