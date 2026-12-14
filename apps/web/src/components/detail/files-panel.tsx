import { useMemo, useState } from "react";
import type { Artifact, ArtifactVersion } from "@/lib/types";
import { buildTree, flattenTree } from "@/lib/tree";
import { formatBytes, formatRelativeTime, cn } from "@/lib/utils";
import { KindGlyph } from "@/components/kind-icon";
import { SourceTag, SideTitle, UserAvatar, VersionBadge } from "@/components/bits";
import { diffVersions } from "@/lib/diff";
import { ChevronRight, FilePlus2, Folder, GitCompare } from "lucide-react";

interface FilesSectionProps {
  version: ArtifactVersion;
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

const ROW = "flex h-8 w-full items-center gap-2 rounded-md pr-2.5 text-left text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/60";

/** 文件区：带层级的文件树，点一下切换预览。 */
export function FilesSection({ version, selectedPath, onSelect }: FilesSectionProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const tree = useMemo(() => buildTree(version.files), [version.files]);
  const rows = useMemo(() => flattenTree(tree, collapsed), [tree, collapsed]);
  const total = version.files.reduce((sum, file) => sum + file.size, 0);

  const toggle = (path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <section className="border-b border-line pb-3">
      <SideTitle
        extra={
          <span className="text-xs text-fg-4 tnum">
            {version.files.length} 个 · {formatBytes(total)}
          </span>
        }
      >
        文件
      </SideTitle>
      {version.files.length === 0 ? (
        <p className="px-3 pb-2 text-xs text-fg-4">这个版本没有文件。</p>
      ) : (
        <ul className="space-y-px px-2">
          {rows.map(({ node, depth }) => {
            const indent = { paddingLeft: 8 + depth * 14 };
            if (node.type === "dir") {
              const open = !collapsed.has(node.path);
              return (
                <li key={node.path}>
                  <button type="button" onClick={() => toggle(node.path)} style={indent} className={cn(ROW, "text-fg-2 hover:bg-accent/60")}>
                    <ChevronRight className={cn("size-3.5 shrink-0 text-fg-4 transition-transform duration-200 ease-brand", open && "rotate-90")} aria-hidden="true" />
                    <Folder className="size-4 shrink-0 text-copper-text/80" aria-hidden="true" strokeWidth={1.75} />
                    <span className="truncate font-mono text-xs">{node.name}</span>
                    <span className="ml-auto text-xs text-fg-4 tnum">{node.count}</span>
                  </button>
                </li>
              );
            }
            const active = node.path === selectedPath;
            const isMain = node.path === version.mainPath;
            return (
              <li key={node.path}>
                <button
                  type="button"
                  onClick={() => onSelect(node.path)}
                  aria-current={active ? "true" : undefined}
                  style={indent}
                  className={cn(
                    ROW,
                    "group relative",
                    active ? "bg-accent text-foreground" : "text-fg-2 hover:bg-accent/55 hover:text-foreground",
                  )}
                >
                  {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-copper-300" aria-hidden="true" />}
                  <KindGlyph kind={node.file.kind} className="size-4" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{node.name}</span>
                  {isMain && (
                    <span
                      title="主文件：默认打开的文件"
                      className="shrink-0 rounded-[4px] border border-copper-line bg-copper-wash px-1 font-sans text-[10px] leading-[16px] text-copper-text"
                    >
                      主
                    </span>
                  )}
                  <span className="shrink-0 text-xs text-fg-4 tnum">{formatBytes(node.file.size)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface VersionsSectionProps {
  artifact: Artifact;
  authors: Record<string, { name: string }>;
  viewedNumber: number;
  onSelect: (number: number) => void;
  onCompare: () => void;
}

/** 版本区：从新到旧列出每次发布，带发布说明和改动概况。 */
export function VersionsSection({ artifact, authors, viewedNumber, onSelect, onCompare }: VersionsSectionProps) {
  const versions = artifact.versions;
  const latest = versions[versions.length - 1];
  return (
    <section className="pb-6">
      <SideTitle
        extra={
          versions.length > 1 ? (
            <button
              type="button"
              onClick={onCompare}
              className="inline-flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-xs text-fg-3 outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <GitCompare className="size-3.5" aria-hidden="true" />
              对比
            </button>
          ) : null
        }
      >
        版本
        <span className="ml-1.5 text-fg-4 tnum">{versions.length}</span>
      </SideTitle>
      <ol className="space-y-1 px-2">
        {[...versions].reverse().map((version) => {
          const index = version.number - 1;
          const previous = index > 0 ? versions[index - 1] : null;
          const changes = previous ? diffVersions(previous, version) : [];
          const modified = changes.filter((change) => change.status === "modified").length;
          const added = changes.filter((change) => change.status === "added").length;
          const removed = changes.filter((change) => change.status === "removed").length;
          const active = version.number === viewedNumber;
          const isLatest = version.number === latest.number;
          return (
            <li key={version.id}>
              <button
                type="button"
                onClick={() => onSelect(version.number)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "relative w-full rounded-md px-2.5 py-2 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/60",
                  active ? "bg-accent" : "hover:bg-accent/55",
                )}
              >
                {active && <span className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-copper-300" aria-hidden="true" />}
                <div className="flex items-center gap-2">
                  <VersionBadge n={version.number} size="sm" />
                  {isLatest && <span className="text-[11px] text-copper-text">最新</span>}
                  <span className="ml-auto text-xs text-fg-4 tnum">{formatRelativeTime(version.createdAt)}</span>
                </div>
                <p className={cn("mt-1.5 line-clamp-2 text-[13px] leading-5", active ? "text-foreground" : "text-fg-2")}>{version.message}</p>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-4">
                  <UserAvatar name={authors[version.authorId]?.name ?? "?"} size="sm" className="size-4 text-[9px]" />
                  <span className="truncate">{authors[version.authorId]?.name ?? "未知"}</span>
                  <SourceTag source={version.source} />
                  {previous && (
                    <span className="ml-auto shrink-0 font-mono text-[11px] tnum" title={`较上一版：修改 ${modified}，新增 ${added}，删除 ${removed}`}>
                      {modified > 0 && <span className="text-copper-text">~{modified} </span>}
                      {added > 0 && <span className="text-success">+{added} </span>}
                      {removed > 0 && <span className="text-danger">−{removed}</span>}
                      {modified + added + removed === 0 && <span>无文件变化</span>}
                    </span>
                  )}
                  {!previous && (
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                      <FilePlus2 className="size-3" aria-hidden="true" />
                      首次发布
                    </span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
