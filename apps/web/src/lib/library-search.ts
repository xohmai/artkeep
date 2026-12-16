/* 工件库的 URL 查询参数：搜索、筛选、排序和视图都写进地址栏，可以刷新、后退和分享。 */

import type { FileKind, ListParams, SortField, TimeRange, Visibility } from "./types";
import { FILE_KINDS } from "./file-kind";

export type ViewMode = "grid" | "list";

export interface LibrarySearch {
  q?: string;
  /** 项目 ID，"none" 表示未归入项目 */
  project?: string;
  creator?: string;
  /** 逗号分隔的格式类别 */
  kinds?: string;
  visibility?: Visibility;
  /** 仅管理员使用：是否查看全部成员（含他人私密工件） */
  all?: boolean;
  range?: TimeRange;
  sort?: SortField;
  view?: ViewMode;
}

export const DEFAULT_SEARCH: Required<Omit<LibrarySearch, "q" | "project" | "creator" | "kinds" | "visibility" | "all">> = {
  range: "all",
  sort: "updated",
  view: "grid",
};

const RANGES: TimeRange[] = ["day", "week", "month", "all"];
const SORTS: SortField[] = ["updated", "created", "title"];
const VISIBILITIES: Visibility[] = ["private", "team"];

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  private: "仅自己可见",
  team: "团队可见",
};

export const RANGE_LABEL: Record<TimeRange, string> = {
  day: "最近 24 小时",
  week: "最近 7 天",
  month: "最近 30 天",
  all: "任何时间",
};

export const SORT_LABEL: Record<SortField, string> = {
  updated: "最近更新",
  created: "最近创建",
  title: "标题",
};

function isFileKind(value: string): value is FileKind {
  return Object.prototype.hasOwnProperty.call(FILE_KINDS, value);
}

/** 把地址栏里的参数收拢成规范的搜索条件，丢掉不认识的值。 */
export function parseLibrarySearch(raw: Record<string, unknown>): LibrarySearch {
  const out: LibrarySearch = {};
  if (typeof raw.q === "string" && raw.q.trim()) out.q = raw.q.trim().slice(0, 100);
  if (typeof raw.project === "string" && raw.project) out.project = raw.project;
  if (typeof raw.creator === "string" && raw.creator) out.creator = raw.creator;
  // 导航时拿到的是数组，刷新时拿到的是逗号分隔的字符串
  const rawKinds = Array.isArray(raw.kinds) ? raw.kinds : typeof raw.kinds === "string" ? raw.kinds.split(",") : [];
  const kinds = [...new Set(rawKinds.filter((kind): kind is string => typeof kind === "string" && isFileKind(kind)))];
  if (kinds.length) out.kinds = kinds.join(",");
  if (typeof raw.visibility === "string" && VISIBILITIES.includes(raw.visibility as Visibility)) {
    out.visibility = raw.visibility as Visibility;
  }
  if (raw.all === true || raw.all === "1" || raw.all === "true") out.all = true;
  if (typeof raw.range === "string" && RANGES.includes(raw.range as TimeRange) && raw.range !== DEFAULT_SEARCH.range) out.range = raw.range as TimeRange;
  if (typeof raw.sort === "string" && SORTS.includes(raw.sort as SortField) && raw.sort !== DEFAULT_SEARCH.sort) out.sort = raw.sort as SortField;
  if ((raw.view === "grid" || raw.view === "list") && raw.view !== DEFAULT_SEARCH.view) out.view = raw.view;
  return out;
}

/** 搜索条件变成接口参数；空值不传。 */
export function toListParams(search: LibrarySearch): ListParams {
  return {
    q: search.q || undefined,
    projectId: search.project,
    creatorId: search.creator,
    kinds: search.kinds ? search.kinds.split(",").filter(isFileKind) : undefined,
    visibility: search.visibility,
    includeAll: search.all || undefined,
    range: search.range ?? DEFAULT_SEARCH.range,
    sort: search.sort ?? DEFAULT_SEARCH.sort,
  };
}

export function activeFilterCount(search: LibrarySearch): number {
  let n = 0;
  if (search.project) n += 1;
  if (search.creator) n += 1;
  if (search.kinds?.length) n += 1;
  if (search.visibility) n += 1;
  if (search.range) n += 1;
  return n;
}
