import type { ArtifactFile, ArtifactVersion } from "./types";

export type ChangeStatus = "added" | "removed" | "modified" | "unchanged";

export interface FileChange {
  path: string;
  status: ChangeStatus;
  before: ArtifactFile | null;
  after: ArtifactFile | null;
}

export interface DiffSummary {
  added: number;
  removed: number;
  modified: number;
  unchanged: number;
}

function sameContent(before: ArtifactFile, after: ArtifactFile): boolean {
  if (before.size !== after.size) return false;
  // 每次上传都会生成新的文件 ID。仅在旧响应或模拟数据缺少摘要时沿用原有判断。
  if (before.sha256 && after.sha256) return before.sha256 === after.sha256;
  return before.contentId === after.contentId;
}

/** 文件级对比：按路径配对，再比较文件内容。 */
export function diffVersions(from: ArtifactVersion | null, to: ArtifactVersion): FileChange[] {
  const before = new Map((from?.files ?? []).map((file) => [file.path, file]));
  const after = new Map(to.files.map((file) => [file.path, file]));
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  return paths.map((path) => {
    const b = before.get(path) ?? null;
    const a = after.get(path) ?? null;
    let status: ChangeStatus = "unchanged";
    if (b && !a) status = "removed";
    else if (!b && a) status = "added";
    else if (b && a && !sameContent(b, a)) status = "modified";
    return { path, status, before: b, after: a };
  });
}

export function summarize(changes: FileChange[]): DiffSummary {
  const summary: DiffSummary = { added: 0, removed: 0, modified: 0, unchanged: 0 };
  for (const change of changes) summary[change.status] += 1;
  return summary;
}

export const CHANGE_META: Record<ChangeStatus, { label: string; className: string; sign: string }> = {
  added: { label: "新增", sign: "+", className: "text-success" },
  removed: { label: "删除", sign: "−", className: "text-danger" },
  modified: { label: "修改", sign: "~", className: "text-copper-text" },
  unchanged: { label: "未变", sign: "=", className: "text-fg-4" },
};
