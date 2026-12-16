import { useMemo, useState, type ReactNode } from "react";
import { MessageSquare, Link2, Lock } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { ArtifactSummary } from "@/lib/types";
import { FILE_KINDS } from "@/lib/file-kind";
import { langOf, tokenizeLines, tokenClass, type TokenType } from "@/lib/highlight";
import { formatBytes, formatRelativeTime, cn } from "@/lib/utils";
import { contentUrl } from "@/lib/content";
import { useCurrentUser } from "@/lib/session";
import { KindIcon } from "@/components/kind-icon";
import { Dot, TagChip, UserAvatar, VersionBadge } from "@/components/bits";

/* ---------- 缩略图：按主文件的类型给出不同的「一瞥」 ---------- */

const WELL = "absolute inset-0 bg-[radial-gradient(85%_95%_at_50%_118%,rgba(224,161,78,.13),transparent_66%)]";
/** 超过这个大小的工件不加载图片缩略图 */
const THUMB_MAX_BYTES = 12 * 1024 * 1024;

function SheetStack({ item, children }: { item: ArtifactSummary; children: ReactNode }) {
  return (
    <>
      {item.versionCount > 1 && (
        <div className="absolute top-[10%] left-1/2 h-5 w-[63%] -translate-x-1/2 rounded-t-[7px] border border-b-0 border-line-2 bg-ink-700" aria-hidden="true" />
      )}
      <div
        className="absolute top-[15%] left-1/2 w-[58%] -translate-x-1/2 overflow-hidden rounded-t-[7px] bg-paper-2 shadow-thumb transition-transform duration-700 ease-brand group-hover:-translate-y-1 group-hover:-translate-x-1/2"
        aria-hidden="true"
      >
        {children}
      </div>
    </>
  );
}

function PaperThumb({ item }: { item: ArtifactSummary }) {
  const bars = [46, 66, 40, 74, 56];
  return (
    <SheetStack item={item}>
      <div className="px-[11%] pt-[13%]">
        <p className="truncate font-serif text-[10px] leading-tight font-semibold text-ink-text">{item.title}</p>
        <div className="mt-[10%] space-y-[5px]">
          {[94, 100, 82].map((width) => (
            <div key={width} className="h-[3px] rounded-full bg-ink-text/15" style={{ width: `${width}%` }} />
          ))}
        </div>
        {item.mainKind === "pdf" ? (
          <div className="mt-[12%] flex h-11 items-end gap-[6%] border-b border-ink-text/15 pb-px">
            {bars.map((height, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-[2px]"
                style={{ height: `${height}%`, background: i === 1 ? "var(--copper-500)" : "rgba(20,18,15,.20)" }}
              />
            ))}
          </div>
        ) : (
          <div className="mt-[12%] overflow-hidden rounded-[3px] border border-ink-text/12">
            {[0, 1, 2].map((row) => (
              <div key={row} className={cn("grid grid-cols-3 gap-px bg-ink-text/10", row > 0 && "border-t border-ink-text/10")}>
                {[72, 46, 58].map((width, col) => (
                  <div key={col} className={cn("bg-paper-2 p-[6px]", row === 0 && "bg-ink-text/[.055]")}>
                    <div className={cn("h-[3px] rounded-full bg-ink-text/28", col > 0 && "ml-auto")} style={{ width: `${width}%` }} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </SheetStack>
  );
}

const CELL_WIDTHS = [62, 44, 80, 52, 68, 38, 86, 58, 70, 46];

function GridThumb() {
  return (
    <div className="absolute inset-x-[11%] top-[17%] bottom-0 overflow-hidden rounded-t-[7px] bg-paper-2 shadow-thumb transition-transform duration-700 ease-brand group-hover:-translate-y-1" aria-hidden="true">
      <div className="grid grid-cols-[15%_repeat(5,1fr)] gap-px border-b border-ink-text/10 bg-ink-text/10 text-center font-mono text-[7px] leading-4 text-ink-text/45">
        {["", "A", "B", "C", "D", "E"].map((label, i) => (
          <div key={i} className="bg-ink-text/[.055]">
            {label}
          </div>
        ))}
      </div>
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="grid grid-cols-[15%_repeat(5,1fr)] gap-px border-b border-ink-text/8 bg-ink-text/8">
          <div className="bg-ink-text/[.025] text-center font-mono text-[7px] leading-[18px] text-ink-text/40">{row + 1}</div>
          {CELL_WIDTHS.slice(row * 2, row * 2 + 5).map((width, col) => (
            <div key={col} className="grid items-center bg-paper-2 px-1.5">
              <div
                className={cn("h-[3px] rounded-full", row === 0 && col === 1 ? "bg-copper-400" : "bg-ink-text/28", col > 0 && "ml-auto")}
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function TextThumb({ item }: { item: ArtifactSummary }) {
  const lines = useMemo(() => {
    if (item.mainKind === "markdown") {
      return (item.snippet ?? "")
        .split("\n")
        .slice(0, 8)
        .map((text) => {
          let type: TokenType = "plain";
          if (/^#{1,6}\s/.test(text)) type = "kw";
          else if (/^\s*(?:[-*+]|\d+\.)\s/.test(text)) type = "key";
          else if (/^\s*[|>]/.test(text) || /^---/.test(text)) type = "com";
          return [{ type, text }];
        });
    }
    return tokenizeLines(item.snippet ?? "", langOf(item.mainPath)).slice(0, 8);
  }, [item.snippet, item.mainPath, item.mainKind]);

  return (
    <div className="absolute inset-x-[9%] top-[13%] bottom-0 overflow-hidden keep-dark rounded-t-[7px] border border-b-0 border-line-2 bg-ink-950/85 shadow-thumb transition-transform duration-700 ease-brand group-hover:-translate-y-1">
      <div className="px-3 pt-3 font-mono text-[9.5px] leading-[1.95]">
        {lines.map((tokens, i) => (
          <div key={i} className="flex gap-2">
            <span className="w-3 shrink-0 text-right text-fg-4/60 select-none">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">
              {tokens.map((token, j) => (
                <span key={j} className={tokenClass(token.type)}>
                  {token.text}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function BrowserThumb() {
  return (
    <div className="absolute inset-x-[9%] top-[12%] bottom-0 overflow-hidden keep-dark rounded-t-[7px] border border-b-0 border-line-2 bg-ink-900 shadow-thumb transition-transform duration-700 ease-brand group-hover:-translate-y-1" aria-hidden="true">
      <div className="flex h-6 items-center gap-1 border-b border-line px-2">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 rounded-full bg-paper/15" />
        ))}
        <span className="mx-auto h-2.5 w-[46%] rounded-full bg-ink-750" />
        <span className="w-4" />
      </div>
      <div className="p-3">
        <div className="flex items-center justify-between">
          <span className="h-1.5 w-8 rounded-full bg-copper-300/80" />
          <span className="flex gap-1.5">
            {[8, 11, 9].map((w) => (
              <span key={w} className="h-1 w-4 rounded-full bg-paper/18" style={{ width: w * 2 }} />
            ))}
          </span>
        </div>
        <div className="mt-3.5 h-2 w-[56%] rounded-[2px] bg-paper/80" />
        <div className="mt-1.5 h-2 w-[38%] rounded-[2px] bg-paper/80" />
        <div className="mt-2 h-1 w-[72%] rounded-full bg-paper/20" />
        <div className="mt-2.5 h-4 w-12 rounded-[3px] bg-copper-300" />
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-8 rounded-[3px] border border-line bg-ink-800 p-1.5">
              <div className="size-2 rounded-[2px] bg-copper-300/45" />
              <div className="mt-1 h-1 w-3/4 rounded-full bg-paper/15" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function IconThumb({ item }: { item: ArtifactSummary }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle,rgba(243,238,228,.07)_1px,transparent_1px)] [background-size:14px_14px]">
      <KindIcon kind={item.mainKind} path={item.mainPath} size="lg" showExt className="transition-transform duration-500 ease-brand group-hover:-translate-y-1" />
    </div>
  );
}

function ImageThumb({ item }: { item: ArtifactSummary }) {
  const [failed, setFailed] = useState(false);
  // 缩略图直接用原图。列表一屏可能有好几十张，太大了就不加载
  const src = item.mainContentId && item.size <= THUMB_MAX_BYTES ? contentUrl({ contentId: item.mainContentId }) : null;
  if (!src || failed) return <IconThumb item={item} />;
  return (
    <img
      src={src}
      alt=""
      decoding="async"
      loading="lazy"
      onError={() => setFailed(true)}
      className="absolute inset-0 size-full object-cover object-top transition-transform duration-700 ease-brand group-hover:scale-[1.03]"
    />
  );
}

export function Thumb({ item }: { item: ArtifactSummary }) {
  let body: ReactNode;
  if (item.mainKind === "docx" || item.mainKind === "pdf") body = <PaperThumb item={item} />;
  else if (item.mainKind === "xlsx" || item.mainKind === "csv") body = <GridThumb />;
  else if (item.mainKind === "html") body = <BrowserThumb />;
  else if (item.mainKind === "image") body = <ImageThumb item={item} />;
  else if (item.snippet && (item.mainKind === "markdown" || item.mainKind === "json" || item.mainKind === "text" || item.mainKind === "code"))
    body = <TextThumb item={item} />;
  else body = <IconThumb item={item} />;

  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-line bg-ink-850">
      <div className={WELL} aria-hidden="true" />
      {body}
    </div>
  );
}

/* ---------- 卡片 ---------- */

function KindTag({ kind, path }: { kind: ArtifactSummary["mainKind"]; path: string }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-[6px] border border-line/60 bg-ink-950/80 pr-1.5 pl-1 text-[11px] font-medium text-fg-2 backdrop-blur-sm">
      <span className="size-2 rounded-[2px]" style={{ background: FILE_KINDS[kind].color }} aria-hidden="true" />
      {FILE_KINDS[kind].label}
      {FILE_KINDS[kind].label !== path.split(".").pop()?.toUpperCase() && (
        <span className="font-mono text-[10px] text-fg-4">{path.split(".").pop()?.toUpperCase()}</span>
      )}
    </span>
  );
}

export function ArtifactCard({ item }: { item: ArtifactSummary }) {
  const me = useCurrentUser();
  const isPrivate = item.visibility === "private";
  const foreignPrivate = isPrivate && Boolean(me && me.id !== item.createdById);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-card shadow-card transition-[border-color,transform,box-shadow] duration-300 ease-brand hover:-translate-y-0.5 hover:border-copper-line hover:shadow-card-hover">
      <Link
        to="/a/$artifactId"
        params={{ artifactId: item.id }}
        aria-label={item.title}
        className="absolute inset-0 z-10 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      />
      <div className="relative">
        <Thumb item={item} />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <KindTag kind={item.mainKind} path={item.mainPath} />
          {isPrivate && (
            <span
              title={foreignPrivate ? "其他成员的私密工件，仅创建者和管理员可见" : "仅自己和管理员可见"}
              className={cn(
                "inline-flex h-5 items-center gap-1 rounded-[6px] border px-1.5 text-[11px] font-medium backdrop-blur-sm",
                foreignPrivate
                  ? "border-copper-line/80 bg-ink-950/85 text-copper-text"
                  : "border-line/60 bg-ink-950/80 text-fg-2",
              )}
            >
              <Lock className="size-2.5" aria-hidden="true" />
              {foreignPrivate ? "他人私密" : "仅自己"}
            </span>
          )}
        </div>
        <div className="absolute top-2.5 right-2.5">
          <VersionBadge n={item.latestVersion} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="truncate-2 text-[15px] leading-[1.45] font-medium text-foreground transition-colors duration-200 group-hover:text-copper-text-bright">
          {item.title}
        </h3>
        {item.description && <p className="truncate-2 text-[13px] leading-[1.55] text-fg-3">{item.description}</p>}
        <div className="mt-auto flex min-h-6 flex-wrap items-center gap-1 pt-1">
          {item.tags.slice(0, 4).map((tag) => (
            <TagChip key={tag} name={tag} />
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-line px-4 py-3 text-xs text-fg-3">
        <div className="flex items-center gap-1.5 overflow-hidden">
          <span className={cn("truncate font-mono text-[11.5px]", item.projectName ? "text-fg-3" : "text-fg-4")}>{item.projectName ?? "未归入项目"}</span>
          <Dot />
          <span className="tnum shrink-0">{item.fileCount} 个文件</span>
          <Dot />
          <span className="tnum shrink-0">{formatBytes(item.size)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <UserAvatar name={item.creatorName} size="sm" />
          <span className="truncate">{item.creatorName}</span>
          <Dot />
          <span className="tnum shrink-0">{formatRelativeTime(item.updatedAt)}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2.5 tnum">
            {item.commentCount > 0 && (
              <span className="inline-flex items-center gap-1" title={`${item.commentCount} 条评论`}>
                <MessageSquare className="size-3" aria-hidden="true" />
                {item.commentCount}
              </span>
            )}
            {item.activeShareCount > 0 && (
              <span className="inline-flex items-center gap-1 text-copper-text" title="有生效中的分享链接">
                <Link2 className="size-3" aria-hidden="true" />
                {item.activeShareCount}
              </span>
            )}
          </span>
        </div>
      </div>
    </article>
  );
}
