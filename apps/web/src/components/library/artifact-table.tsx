import { Link } from "@tanstack/react-router";
import type { ArtifactSummary } from "@/lib/types";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import { useCurrentUser } from "@/lib/session";
import { KindIcon } from "@/components/kind-icon";
import { KindLabel, TagChip, UserAvatar, VersionBadge, VisibilityBadge } from "@/components/bits";
import { Skeleton } from "@/components/ui/skeleton";

/** 列表视图：信息更密，适合按项目、创建者扫一眼。 */
export function ArtifactTable({ items }: { items: ArtifactSummary[] }) {
  const me = useCurrentUser();
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-card shadow-card">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="text-xs text-fg-3">
            <th scope="col" className="w-[46%] py-2.5 pr-3 pl-4 font-medium">
              标题
            </th>
            <th scope="col" className="hidden py-2.5 pr-3 font-medium sm:table-cell">
              项目
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium">
              版本
            </th>
            <th scope="col" className="hidden py-2.5 pr-3 font-medium md:table-cell">
              创建者
            </th>
            <th scope="col" className="hidden py-2.5 pr-3 font-medium lg:table-cell">
              文件
            </th>
            <th scope="col" className="py-2.5 pr-4 font-medium">
              更新时间
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            return (
              <tr key={item.id} className="group border-t border-line transition-colors duration-150 hover:bg-accent/55">
                <td className="max-w-0 py-3 pr-3 pl-4">
                  <div className="flex items-start gap-3">
                    <KindIcon kind={item.mainKind} path={item.mainPath} size="sm" className="mt-0.5" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Link
                          to="/a/$artifactId"
                          params={{ artifactId: item.id }}
                          className="min-w-0 truncate-2 text-[14px] leading-[1.45] font-medium text-foreground outline-none transition-colors group-hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {item.title}
                        </Link>
                        {item.visibility === "private" && (
                          <VisibilityBadge
                            visibility="private"
                            foreignPrivate={Boolean(me && me.id !== item.createdById)}
                            size="sm"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 hidden truncate text-[12.5px] text-fg-3 sm:block">{item.description}</p>
                      {item.tags.length > 0 && (
                        <div className="mt-1.5 hidden flex-wrap gap-1 xl:flex">
                          {item.tags.slice(0, 3).map((tag) => (
                            <TagChip key={tag} name={tag} className="h-[22px] px-2 text-[11px]" />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="hidden py-3 pr-3 sm:table-cell">
                  {item.projectName ? <span className="font-mono text-xs text-fg-3">{item.projectName}</span> : <span className="text-fg-4">—</span>}
                </td>
                <td className="py-3 pr-3">
                  <span className="inline-flex items-center gap-2">
                    <VersionBadge n={item.latestVersion} />
                    {item.versionCount > 1 && <span className="text-xs text-fg-4 tnum">共 {item.versionCount} 个</span>}
                  </span>
                </td>
                <td className="hidden py-3 pr-3 md:table-cell">
                  <span className="inline-flex items-center gap-2 text-fg-2">
                    <UserAvatar name={item.creatorName} size="sm" />
                    <span className="truncate">{item.creatorName}</span>
                  </span>
                </td>
                <td className="hidden py-3 pr-3 text-xs text-fg-3 lg:table-cell">
                  <span className="flex items-center gap-1.5">
                    <KindLabel kind={item.mainKind} />
                    <span className="tnum">
                      {item.fileCount} 个 · {formatBytes(item.size)}
                    </span>
                  </span>
                </td>
                <td className="py-3 pr-4 text-xs text-fg-3 tnum">{formatRelativeTime(item.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function LibrarySkeleton({ view }: { view: "grid" | "list" }) {
  if (view === "list") {
    return (
      <div className="overflow-hidden rounded-lg border border-line bg-card shadow-card">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-0">
            <Skeleton className="size-7 rounded-[7px]" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5" style={{ width: `${34 + ((i * 29) % 40)}%` }} />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="hidden h-3 w-24 sm:block" />
            <Skeleton className="h-5 w-9 rounded-full" />
            <Skeleton className="h-3 w-16" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-lg border border-line bg-card">
          <Skeleton className="aspect-[16/10] rounded-none" />
          <div className="space-y-3 p-4">
            <Skeleton className="h-4" style={{ width: `${48 + ((i * 23) % 36)}%` }} />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
            <div className="flex gap-1.5 pt-1">
              <Skeleton className="h-6 w-12 rounded-full" />
              <Skeleton className="h-6 w-14 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
