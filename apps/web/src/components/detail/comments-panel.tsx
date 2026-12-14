import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Bot, MessageSquare, PanelRightClose, Trash2 } from "lucide-react";
import type { ArtifactDetail } from "@/lib/types";
import { toast } from "sonner";
import { useAddComment, useDeleteComment } from "@/api/queries";
import { useCurrentUser } from "@/lib/session";
import { formatRelativeTime, isMac, cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VersionBadge } from "@/components/bits";
import { EmptyState } from "@/components/empty-state";
import { KbdPair } from "@/components/code-block";

interface CommentsPanelProps {
  detail: ArtifactDetail;
  /** 正在查看的版本号，新评论默认针对它 */
  viewedNumber: number;
  onJumpVersion: (number: number) => void;
  /** 传了就在标题栏显示「收起」 */
  onCollapse?: () => void;
}

type Filter = "all" | "current";

/** 评论：针对具体版本留言，agent 写入的评论会标出来。 */
export function CommentsPanel({ detail, viewedNumber, onJumpVersion, onCollapse }: CommentsPanelProps) {
  const me = useCurrentUser();
  const add = useAddComment(detail.artifact.id);
  const remove = useDeleteComment(detail.artifact.id);
  const [filter, setFilter] = useState<Filter>("all");
  const [target, setTarget] = useState<number>(viewedNumber);
  const [body, setBody] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const currentCount = useMemo(
    () => detail.comments.filter((comment) => comment.versionNumber === viewedNumber).length,
    [detail.comments, viewedNumber],
  );
  const comments = useMemo(
    () => (filter === "current" ? detail.comments.filter((comment) => comment.versionNumber === viewedNumber) : detail.comments),
    [detail.comments, filter, viewedNumber],
  );

  // 看的是哪个版本，新评论就针对哪个版本
  useEffect(() => setTarget(viewedNumber), [viewedNumber]);

  // 新评论进来时，原来就在底部的话跟着滚到底
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [comments.length]);

  const canSubmit = body.trim().length > 0 && !add.isPending;

  const submit = () => {
    if (!canSubmit) return;
    add.mutate(
      { versionNumber: target, body: body.trim() },
      {
        onSuccess: () => {
          setBody("");
          atBottom.current = true;
          setFilter("all");
        },
        onError: (error: Error) => toast.error(error.message || "评论发表失败"),
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
          评论
          <span className="text-xs font-normal text-fg-4 tnum">{detail.comments.length}</span>
        </h2>
        <div className="flex items-center gap-1">
          <div role="radiogroup" aria-label="评论范围" className="inline-flex rounded-md border border-line bg-ink-950/40 p-0.5">
            {(
              [
                { id: "all", label: "全部版本", count: detail.comments.length },
                { id: "current", label: `v${viewedNumber}`, count: currentCount },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={cn(
                  "h-6 rounded-[5px] px-2 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                  filter === option.id ? "bg-ink-600 font-medium text-foreground" : "text-fg-3 hover:text-fg-2",
                )}
              >
                {option.label}
                <span className="ml-1 text-fg-4 tnum">{option.count}</span>
              </button>
            ))}
          </div>
          {onCollapse && (
            <Button variant="ghost" size="icon-sm" className="size-7" aria-label="收起评论" title="收起评论" onClick={onCollapse}>
              <PanelRightClose className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          const el = event.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {comments.length === 0 ? (
          <EmptyState
            compact
            icon={MessageSquare}
            title={detail.comments.length === 0 ? "还没有评论" : `v${viewedNumber} 还没有评论`}
            description="评论针对具体版本，其他成员和 agent 都能读到。比如告诉 agent 哪一页要改。"
          />
        ) : (
          <ol className="space-y-5">
            {comments.map((comment) => {
              const author = detail.authors[comment.authorId];
              const mine = me?.id === comment.authorId || me?.role === "admin";
              return (
                <li key={comment.id} className="group flex gap-3 animate-fade-in">
                  <Avatar size="sm" className={cn("mt-0.5 border border-copper-line/60", comment.byAgent && "border-info/30 bg-info/10")}>
                    {comment.byAgent ? (
                      <Bot className="m-auto size-[14px] text-info" strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <span className="m-auto text-[11px] font-medium text-copper-text">{author?.name.slice(0, 1) ?? "?"}</span>
                    )}
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-4">
                      <span className="text-[13px] font-medium text-fg-2">
                        {author?.name ?? "已删除的成员"}
                        {comment.byAgent && <span className="text-fg-3">的 agent</span>}
                      </span>
                      <button
                        type="button"
                        onClick={() => onJumpVersion(comment.versionNumber)}
                        className="rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                        title={`查看 v${comment.versionNumber}`}
                      >
                        <VersionBadge n={comment.versionNumber} size="sm" />
                      </button>
                      <span className="tnum">{formatRelativeTime(comment.createdAt)}</span>
                      {mine && (
                        <button
                          type="button"
                          aria-label="删除这条评论"
                          title="删除评论"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(comment.id, { onError: (error: Error) => toast.error(error.message || "删除失败") })}
                          className="ml-auto grid size-6 place-items-center rounded-md text-fg-4 opacity-0 outline-none transition-opacity hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-[13.5px] leading-6 whitespace-pre-wrap break-words text-fg-2">{comment.body}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <form
        className="shrink-0 border-t border-line p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="rounded-lg border border-line bg-ink-950/40 transition-colors focus-within:border-copper-line">
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`针对 v${target} 留言，agent 也能读到`}
            aria-label="写评论"
            className="min-h-[76px] resize-none border-0 bg-transparent px-3 py-2.5 shadow-none focus-visible:ring-0"
          />
          <div className="flex items-center gap-2 px-2.5 pb-2">
            <span className="text-xs text-fg-3">
              针对 <VersionBadge n={target} size="sm" className="align-[-3px]" />
            </span>
            <span className="ml-auto hidden items-center gap-1 text-xs text-fg-4 sm:flex">
              <KbdPair keys={[isMac ? "⌘" : "Ctrl", "Enter"]} />
              发送
            </span>
            <Button type="submit" size="sm" disabled={!canSubmit} className="ml-auto sm:ml-0">
              发表评论
            </Button>
          </div>
        </div>
        {add.isError && <p className="mt-1.5 text-xs text-danger">评论没有发出去，再试一次。</p>}
      </form>
    </div>
  );
}
