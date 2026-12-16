import { useEffect, useState } from "react";
import { GitCompare } from "lucide-react";
import type { Artifact } from "@/lib/types";
import { CHANGE_META, diffVersions, summarize } from "@/lib/diff";
import { formatBytes, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface CompareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  artifact: Artifact;
}

interface Option {
  value: number;
  label: string;
  disabled?: boolean;
}

function VersionPicker({ label, value, onChange, options }: { label: string; value: number; onChange: (value: number) => void; options: Option[] }) {
  const current = options.find((option) => option.value === value);
  return (
    <label className="grid min-w-0 gap-1.5">
      <span className="text-xs text-fg-3">{label}</span>
      <Select value={String(value)} onValueChange={(next) => onChange(Number(next))}>
        {/* 版本说明可能很长：选框里只显示一行，完整内容放在下拉里和悬停提示里 */}
        <SelectTrigger aria-label={label} title={current?.label} className="w-full min-w-0 [&>span]:min-w-0 [&>span]:truncate">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={String(option.value)} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

const ORDER: Record<string, number> = { modified: 0, added: 1, removed: 2, unchanged: 3 };

/** 版本对比（文件级）：选两个版本，看哪些文件新增、删除、修改。 */
export function CompareDialog({ open, onOpenChange, artifact }: CompareDialogProps) {
  const versions = artifact.versions;
  const latest = versions[versions.length - 1];
  const previous = versions[versions.length - 2];
  const initial = { from: previous?.number ?? 0, to: latest?.number ?? 0 };

  const [range, setRange] = useState(initial);
  // 每次打开都回到「上一版 → 最新版」
  useEffect(() => {
    if (open) setRange(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (versions.length < 2) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>对比版本</DialogTitle>
            <DialogDescription>这个工件目前只有一个版本。追加版本之后，可以在这里比较两个版本的文件。</DialogDescription>
          </DialogHeader>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            知道了
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  const options: Option[] = [...versions].reverse().map((version) => ({ value: version.number, label: `v${version.number} · ${version.message}` }));
  const fromOptions = options.map((option) => ({ ...option, disabled: option.value >= range.to }));
  const toOptions = options.map((option) => ({ ...option, disabled: option.value <= range.from }));

  const fromVersion = versions.find((version) => version.number === range.from) ?? previous;
  const toVersion = versions.find((version) => version.number === range.to) ?? latest;
  const changes = diffVersions(fromVersion, toVersion).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const summary = summarize(changes);

  const setFrom = (from: number) => setRange((current) => ({ from, to: from >= current.to ? from + 1 : current.to }));
  const setTo = (to: number) => setRange((current) => ({ to, from: to <= current.from ? to - 1 : current.from }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>对比版本</DialogTitle>
          <DialogDescription className="break-words">按文件比较「{artifact.title}」的两个版本。</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
          <VersionPicker label="从" value={range.from} onChange={setFrom} options={fromOptions} />
          <GitCompare className="mb-2 size-4 text-fg-4" aria-hidden="true" />
          <VersionPicker label="到" value={range.to} onChange={setTo} options={toOptions} />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-3 tnum">
          <span className="font-medium text-fg-2">
            v{fromVersion.number} → v{toVersion.number}
          </span>
          <span className="text-copper-text">~ 修改 {summary.modified}</span>
          <span className="text-success">+ 新增 {summary.added}</span>
          <span className="text-danger">− 删除 {summary.removed}</span>
          <span className="text-fg-4">= 未变 {summary.unchanged}</span>
        </div>

        <div className="max-h-[44vh] overflow-y-auto rounded-lg border border-line">
          <table className="w-full border-collapse text-[13px]">
            <thead className="sticky top-0 z-10 bg-popover text-xs text-fg-3">
              <tr>
                <th scope="col" className="w-20 py-2 pr-2 pl-3 text-left font-medium">
                  变化
                </th>
                <th scope="col" className="py-2 pr-3 text-left font-medium">
                  文件
                </th>
                <th scope="col" className="w-20 whitespace-nowrap py-2 pr-3 text-right font-medium sm:w-px">
                  大小
                </th>
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => {
                const meta = CHANGE_META[change.status];
                return (
                  <tr key={change.path} className={cn("border-t border-line", change.status === "unchanged" && "text-fg-4")}>
                    <td className={cn("py-2 pr-2 pl-3 font-mono text-xs", meta.className)}>
                      {meta.sign} {meta.label}
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs [overflow-wrap:anywhere]" title={change.path}>
                      {change.path}
                    </td>
                    <td className="py-2 pr-3 text-right text-xs tnum sm:whitespace-nowrap">
                      {change.before && change.after && change.before.size !== change.after.size
                        ? `${formatBytes(change.before.size)} → ${formatBytes(change.after.size)}`
                        : formatBytes((change.after ?? change.before)?.size ?? NaN)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
