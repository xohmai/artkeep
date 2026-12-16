/* 系统设置：公开注册、上传限制、存储用量。 */

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUpRight, Globe, MessageSquareWarning, RotateCcw, Save } from "lucide-react";
import type { SiteSettings, Visibility } from "@/lib/types";
import { toast } from "sonner";
import { useSettings, useStorageUsage, useUpdateSettings } from "@/api/queries";
import { GitHubIcon } from "@/components/brand";
import { ChoiceGroup } from "@/components/choice-group";
import { KindGlyph } from "@/components/kind-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { inputClass } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/switch";
import { FILE_KINDS } from "@/lib/file-kind";
import { LINKS } from "@/lib/links";
import { cn, formatBytes, formatCount } from "@/lib/utils";
import { AdminPageHeader, Panel } from "./admin-ui";

const MB = 1024 * 1024;

/** 上传限制的表单：三项都填整数，前两项单位是 MB */
interface LimitsForm {
  maxFileSize: number | "";
  maxVersionSize: number | "";
  maxFilesPerVersion: number | "";
}

type LimitsErrors = Partial<Record<keyof LimitsForm, string>>;

function toForm(settings: SiteSettings): LimitsForm {
  return {
    maxFileSize: Math.round(settings.limits.maxFileSize / MB),
    maxVersionSize: Math.round(settings.limits.maxVersionSize / MB),
    maxFilesPerVersion: settings.limits.maxFilesPerVersion,
  };
}

function validate(form: LimitsForm): LimitsErrors {
  const errors: LimitsErrors = {};
  const positive = (value: number | "") => value !== "" && Number.isInteger(value) && value > 0;
  if (!positive(form.maxFileSize)) errors.maxFileSize = "填一个大于 0 的整数";
  if (!positive(form.maxVersionSize)) errors.maxVersionSize = "填一个大于 0 的整数";
  else if (positive(form.maxFileSize) && Number(form.maxVersionSize) < Number(form.maxFileSize)) {
    errors.maxVersionSize = "不能小于单个文件的上限";
  }
  if (!positive(form.maxFilesPerVersion)) errors.maxFilesPerVersion = "填一个大于 0 的整数";
  return errors;
}

/** 正好是整数 GB 就不带小数：20 GB 而不是 20.0 GB */
function roundBytes(bytes: number): string {
  return bytes % (1024 * MB) === 0 ? formatBytes(bytes, 0) : formatBytes(bytes);
}

export function SettingsPage() {
  const query = useSettings();
  const usage = useStorageUsage();
  const update = useUpdateSettings();
  const [form, setForm] = useState<LimitsForm | null>(null);
  const [errors, setErrors] = useState<LimitsErrors>({});

  // 保存成功后服务端会回传最新设置，表单跟着回到已保存的样子
  useEffect(() => {
    if (query.data) setForm(toForm(query.data));
  }, [query.data]);

  const settings = query.data;
  const dirty = Boolean(settings && form && JSON.stringify(form) !== JSON.stringify(toForm(settings)));

  const saveSignup = (next: boolean) =>
    update.mutate(
      { publicSignup: next },
      {
        onSuccess: () => toast.success(next ? "已打开公开注册" : "已关闭公开注册"),
        onError: (error: Error) => toast.error(error.message || "没有保存成功，请稍后再试"),
      },
    );

  const saveDefaultVisibility = (next: Visibility) => {
    if (next === settings?.defaultVisibility) return;
    update.mutate(
      { defaultVisibility: next },
      {
        onSuccess: () => toast.success(next === "team" ? "默认可见范围已设为「团队可见」" : "默认可见范围已设为「仅自己可见」"),
        onError: (error: Error) => toast.error(error.message || "没有保存成功，请稍后再试"),
      },
    );
  };

  const saveLimits = (event: FormEvent) => {
    event.preventDefault();
    if (!form || !settings) return;
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    update.mutate(
      {
        limits: {
          ...settings.limits,
          maxFileSize: Number(form.maxFileSize) * MB,
          maxVersionSize: Number(form.maxVersionSize) * MB,
          maxFilesPerVersion: Number(form.maxFilesPerVersion),
        },
      },
      {
        onSuccess: () => toast.success("上传限制已保存"),
        onError: (error: Error) => toast.error(error.message || "没有保存成功，请稍后再试"),
      },
    );
  };

  const set = (field: keyof LimitsForm, value: number | "") => {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  };

  const used = usage.data?.usedBytes ?? 0;
  const quota = usage.data?.quotaBytes ?? 1;
  const percent = Math.min(100, (used / quota) * 100);

  return (
    <div className="grid gap-5">
      <AdminPageHeader section="/admin/settings" title="系统设置" description="谁能注册、新建工件的默认可见范围、上传限制，以及库占了多少空间。" />

      <Panel
        title="公开注册"
        description={
          settings?.publicSignup
            ? "已开启。登录页会出现「创建账号」，任何人都能自己注册成成员。"
            : "已关闭。新成员只能由管理员在「成员」页里添加。"
        }
        actions={
          <span className="flex items-center gap-2.5">
            <span className="text-[13px] text-fg-2">{settings?.publicSignup ? "已开启" : "已关闭"}</span>
            <Switch
              checked={settings?.publicSignup ?? false}
              onChange={saveSignup}
              disabled={!settings || update.isPending}
              aria-label="公开注册"
            />
          </span>
        }
      >
        <p className="max-w-2xl text-xs leading-5 text-fg-3">
          开启后，任何能访问本站点的人都可以自行注册并查阅团队中开放的工件。
        </p>
      </Panel>

      <Panel
        title="新建工件默认可见范围"
        description={
          settings?.defaultVisibility === "team"
            ? "当前默认为「团队可见」。新发布的工件默认对所有登录成员开放。"
            : "当前默认为「仅自己可见」。新发布的工件只有创建者和管理员能看到，需要时可手动在团队中开放。"
        }
        actions={
          <ChoiceGroup
            size="sm"
            aria-label="新建工件默认可见范围"
            options={[
              { value: "private", label: "仅自己可见" },
              { value: "team", label: "团队可见" },
            ]}
            value={settings?.defaultVisibility ?? "private"}
            onChange={(next) => saveDefaultVisibility(next as Visibility)}
            disabled={!settings || update.isPending}
          />
        }
      >
        <p className="max-w-2xl text-xs leading-5 text-fg-3">
          成员在发布页、CLI 或 MCP 中仍可单独指定可见范围，发布后也可随时切换。修改这里只影响之后新建的工件。
        </p>
      </Panel>

      <Panel
        title="上传限制"
        description="超过限制的文件会被拒绝，发布页会按这里的数字提前提示。"
        actions={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!settings || update.isPending}
                onClick={() => settings && setForm(toForm(settings))}
              >
                <RotateCcw aria-hidden="true" />
                撤销修改
              </Button>
            )}
            <Button type="submit" form="limits-form" disabled={!dirty || update.isPending}>
              <Save aria-hidden="true" />
              {update.isPending ? "正在保存…" : "保存"}
            </Button>
          </div>
        }
      >
        <form id="limits-form" onSubmit={saveLimits} noValidate className="grid max-w-3xl gap-4 sm:grid-cols-3">
          <LimitField
            id="limit-file"
            label="单个文件上限"
            unit="MB"
            value={form?.maxFileSize ?? ""}
            error={errors.maxFileSize}
            onChange={(value) => set("maxFileSize", value)}
          />
          <LimitField
            id="limit-version"
            label="单个版本上限"
            unit="MB"
            value={form?.maxVersionSize ?? ""}
            error={errors.maxVersionSize}
            onChange={(value) => set("maxVersionSize", value)}
          />
          <LimitField
            id="limit-files"
            label="每个版本最多文件数"
            unit="个"
            value={form?.maxFilesPerVersion ?? ""}
            error={errors.maxFilesPerVersion}
            onChange={(value) => set("maxFilesPerVersion", value)}
          />
        </form>
      </Panel>

      <Panel
        title="存储用量"
        description="按所有版本的全部文件累加，历史版本也占空间。"
        actions={
          usage.data && (
            <span className="tnum text-[13px] text-fg-2">
              {roundBytes(usage.data.usedBytes)} / {roundBytes(usage.data.quotaBytes)}
            </span>
          )
        }
      >
        {usage.isPending ? (
          <div className="h-24 animate-pulse rounded-lg bg-ink-750" />
        ) : usage.data ? (
          <div className="grid gap-6">
            <div>
              <Progress value={percent} className="h-2.5" aria-label={`已用 ${percent.toFixed(1)}%`} />
              <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-fg-3 tnum">
                <span>已用 {percent.toFixed(1)}%</span>
                <span>{formatCount(usage.data.versions)} 个版本</span>
                <span>{formatCount(usage.data.files)} 个文件</span>
                <span>剩余 {roundBytes(Math.max(0, usage.data.quotaBytes - usage.data.usedBytes))}</span>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <UsageBreakdown title="按项目">
                {usage.data.byProject.slice(0, 6).map((row) => (
                  <UsageRow key={row.id ?? "none"} label={row.name} bytes={row.bytes} max={usage.data.byProject[0]?.bytes || 1} mono={row.id !== null} />
                ))}
              </UsageBreakdown>
              <UsageBreakdown title="按格式">
                {usage.data.byKind.slice(0, 6).map((row) => (
                  <UsageRow
                    key={row.kind}
                    label={FILE_KINDS[row.kind]?.label ?? "文件"}
                    bytes={row.bytes}
                    max={usage.data.byKind[0]?.bytes || 1}
                    glyph={<KindGlyph kind={row.kind} className="size-3.5" />}
                  />
                ))}
              </UsageBreakdown>
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-fg-3">
            用量没有加载出来。
            <button type="button" onClick={() => void usage.refetch()} className="rounded text-copper-text outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60">
              重试
            </button>
          </p>
        )}
      </Panel>

      <Panel
        title="关于 Artkeep"
        description="开源自部署的团队与 Agent 工件库，遵循 Apache-2.0 协议。"
      >
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={LINKS.website}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Globe className="size-3.5 text-fg-3" aria-hidden="true" />
            官网与文档
            <ArrowUpRight className="size-3.5 text-fg-4" aria-hidden="true" />
          </a>
          <a
            href={LINKS.repo}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <GitHubIcon className="size-3.5 text-fg-3" />
            GitHub 仓库
            <ArrowUpRight className="size-3.5 text-fg-4" aria-hidden="true" />
          </a>
          <a
            href={LINKS.issues}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <MessageSquareWarning className="size-3.5 text-fg-3" aria-hidden="true" />
            反馈问题
            <ArrowUpRight className="size-3.5 text-fg-4" aria-hidden="true" />
          </a>
        </div>
      </Panel>
    </div>
  );
}

function LimitField({
  id,
  label,
  unit,
  value,
  error,
  hint,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  value: number | "";
  error?: string;
  hint?: string;
  onChange: (value: number | "") => void;
}) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className={cn("text-[13px] font-medium", error ? "text-danger" : "text-fg-2")}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={value}
          onChange={(event) => onChange(event.target.value === "" ? "" : Number(event.target.value))}
          aria-invalid={Boolean(error)}
          className={cn(inputClass, "tnum pr-12 text-right")}
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-fg-4">{unit}</span>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-3">{hint}</p>
      ) : null}
    </div>
  );
}

function UsageBreakdown({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-medium tracking-[0.08em] text-fg-3 select-none">{title}</h3>
      <ul className="mt-2 space-y-1.5">{children}</ul>
    </div>
  );
}

function UsageRow({ label, bytes, max, mono, glyph }: { label: string; bytes: number; max: number; mono?: boolean; glyph?: ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,6.5rem)_1fr_auto] items-center gap-3 text-[13px] md:grid-cols-[minmax(0,9.5rem)_1fr_auto]">
      <span className={cn("flex min-w-0 items-center gap-1.5 truncate text-fg-2", mono && "font-mono text-xs")}>
        {glyph}
        <span className="truncate" title={label}>{label}</span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-ink-700" aria-hidden="true">
        <span className="block h-full rounded-full bg-copper-300/80" style={{ width: `${Math.max(2, (bytes / max) * 100)}%` }} />
      </span>
      <span className="w-20 text-right text-xs text-fg-3 tnum">{formatBytes(bytes)}</span>
    </li>
  );
}
