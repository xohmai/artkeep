import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  CloudUpload,
  FilePlus2,
  FolderOpen,
  LoaderCircle,
  Lock,
  Plus,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import type { Artifact, ArtifactDetail, FileKind, ProgressEvent, Visibility } from "@/lib/types";
import { ApiError } from "@/api";
import { toast } from "sonner";
import { queryKeys, useAppendVersion, useCreateArtifact, useLibraryMeta } from "@/api/queries";
import { useDocumentTitle } from "@/lib/use-document-title";
import { filesFromDataTransfer, filesFromFileList, type LocalFile } from "@/lib/drop";
import { kindOf } from "@/lib/file-kind";
import { basename, dirname, formatBytes, cn } from "@/lib/utils";
import { pendingUpload, usePendingUpload } from "@/lib/pending-upload";
import { KindGlyph } from "@/components/kind-icon";
import { VisibilityBadge } from "@/components/bits";
import { Field } from "@/components/field";
import { CopyButton } from "@/components/copy-button";
import { InlineCode } from "@/components/code-block";
import { TagsInput } from "./tags-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Entry {
  /** 用路径当标识，同一个路径只保留最后拖进来的那个 */
  id: string;
  file: File;
  path: string;
  kind: FileKind;
}

type Stage = "edit" | "uploading" | "done";

interface PublishPageProps {
  /** 追加版本时带上目标工件；不传就是新建 */
  target?: ArtifactDetail;
}

const KIND_PRIORITY: FileKind[] = ["docx", "pdf", "pptx", "markdown", "html", "xlsx", "image", "csv", "json", "code", "text", "audio", "video", "other"];

function prettyName(path: string): string {
  return basename(path).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || basename(path);
}

function toEntries(incoming: LocalFile[]): Entry[] {
  return incoming.map((item): Entry => ({ id: item.path, file: item.file, path: item.path, kind: kindOf(item.path) }));
}

/** 发布页：拖进文件、填好信息、看进度。新建工件和追加版本共用这一套。 */
export function PublishPage({ target }: PublishPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const meta = useLibraryMeta();
  const pending = usePendingUpload();
  const create = useCreateArtifact();
  const append = useAppendVersion();
  useDocumentTitle(target ? "追加版本" : "上传文件");

  const [stage, setStage] = useState<Stage>("edit");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [projectName, setProjectName] = useState(target?.projectName ?? "");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [visibilityTouched, setVisibilityTouched] = useState(false);
  const [message, setMessage] = useState("");
  const [mainPath, setMainPath] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [done, setDone] = useState<Artifact | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const addFiles = useCallback((incoming: LocalFile[]) => {
    if (incoming.length === 0) return;
    setEntries((prev) => {
      const map = new Map(prev.map((entry) => [entry.id, entry]));
      for (const entry of toEntries(incoming)) map.set(entry.id, entry);
      return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
    });
  }, []);

  // 从别的页面拖着文件跳过来时，接住那批文件
  useEffect(() => {
    if (pending.length > 0) {
      addFiles(pending);
      pendingUpload.clear();
    }
  }, [pending, addFiles]);

  const mainEntry = useMemo(() => {
    const chosen = entries.find((entry) => entry.path === mainPath);
    if (chosen) return chosen;
    return entries.reduce((best, entry) => (KIND_PRIORITY.indexOf(entry.kind) < KIND_PRIORITY.indexOf(best.kind) ? entry : best), entries[0]);
  }, [entries, mainPath]);

  // 没有手动改过标题时，跟着主文件的文件名走
  useEffect(() => {
    if (!titleTouched) setTitle(mainEntry ? prettyName(mainEntry.path) : "");
  }, [mainEntry, titleTouched]);

  // 没有手动改过可见范围时，跟着站点默认设置走
  useEffect(() => {
    if (!visibilityTouched && meta.data?.defaultVisibility) {
      setVisibility(meta.data.defaultVisibility);
    }
  }, [meta.data?.defaultVisibility, visibilityTouched]);

  const limits = meta.data?.limits;
  const totalSize = entries.reduce((sum, entry) => sum + entry.file.size, 0);
  const problems = useMemo(() => {
    if (!limits) return [];
    const list: string[] = [];
    const oversized = entries.filter((entry) => entry.file.size > limits.maxFileSize);
    if (oversized.length > 0) list.push(`${oversized.length} 个文件超过单个文件 ${formatBytes(limits.maxFileSize, 0)} 的上限`);
    if (totalSize > limits.maxVersionSize) list.push(`文件总大小超过 ${formatBytes(limits.maxVersionSize, 0)} 的上限`);
    if (entries.length > limits.maxFilesPerVersion) list.push(`文件数量超过上限，每个版本最多 ${limits.maxFilesPerVersion} 个`);
    return list;
  }, [entries, totalSize, limits]);

  const latestNumber = target ? target.artifact.versions[target.artifact.versions.length - 1].number : 0;
  const canSubmit = stage === "edit" && entries.length > 0 && (Boolean(target) || title.trim().length > 0) && problems.length === 0;
  const nextVersion = latestNumber + 1;

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    void filesFromDataTransfer(event.dataTransfer).then(addFiles);
  };

  const pick = (input: typeof fileInput) => {
    const element = input.current;
    if (!element) return;
    element.value = "";
    element.click();
  };

  const submit = () => {
    if (!canSubmit || !mainEntry) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ index: 0, fileProgress: 0, totalProgress: 0, phase: "uploading" });
    setStage("uploading");

    const finish = (artifact: Artifact) => {
      abortRef.current = null;
      setDone(artifact);
      setStage("done");
    };

    const onError = (error: Error) => {
      abortRef.current = null;
      if (error.name === "AbortError" || error instanceof ApiError && error.code === "aborted") {
        toast("已取消上传", { description: "文件还在这里，可以接着发布。" });
      } else if (error instanceof ApiError && error.code === "stale_version") {
        // 准备的这段时间里别人发过新版本。刷新到最新，确认之后再发
        toast.error("这个工件刚有了新版本", { description: "页面已经更新到最新版本，看一眼再重新发布。" });
        if (target) void queryClient.invalidateQueries({ queryKey: queryKeys.artifact(target.artifact.id) });
      } else {
        toast.error(error.message || "发布没有成功，请稍后再试");
      }
      setStage("edit");
      setProgress(null);
    };

    // 文件原样上传，浏览器不先读一遍内容
    const files = entries.map((entry) => ({ path: entry.path, file: entry.file }));

    if (target) {
      append.mutate(
        { artifactId: target.artifact.id, input: { message, mainPath: mainEntry.path, baseline: latestNumber, files }, onProgress: setProgress, signal: controller.signal },
        { onSuccess: finish, onError },
      );
    } else {
      create.mutate(
        {
          input: { title: title.trim(), description: description.trim(), tags, projectName: projectName.trim(), visibility, mainPath: mainEntry.path, files },
          onProgress: setProgress,
          signal: controller.signal,
        },
        { onSuccess: finish, onError },
      );
    }
  };

  const cancelUpload = () => abortRef.current?.abort();

  const reset = () => {
    setStage("edit");
    setDone(null);
    setProgress(null);
    setEntries([]);
    setTitleTouched(false);
    setDescription("");
    setTags([]);
    setVisibilityTouched(false);
    setVisibility(meta.data?.defaultVisibility ?? "private");
    setMessage("");
    setMainPath(null);
  };

  const leave = () => {
    if (target) void navigate({ to: "/a/$artifactId", params: { artifactId: target.artifact.id } });
    else void navigate({ to: "/" });
  };

  /* ---------- 发布成功 ---------- */
  if (stage === "done" && done) {
    const version = done.versions[done.versions.length - 1];
    const url = `${window.location.origin}/a/${done.id}`;
    const cliAppend = `artkeep publish ${done.id} <路径> --message "说明"`;
    return (
      <main className="grid flex-1 place-items-center px-6 py-16">
        <div className="flex w-full max-w-md flex-col items-center text-center animate-rise-in">
          <div className="grid size-16 place-items-center rounded-2xl border border-copper-line bg-copper-wash text-copper-text [&_svg]:size-7">
            <Check strokeWidth={1.75} aria-hidden="true" />
          </div>
          <p className="mt-6 font-mono text-xs tracking-[0.16em] text-copper-text-dim">
            已发布 <span className="font-semibold">v{version.number}</span>
          </p>
          <h1 className="mt-2 font-serif text-[28px] leading-tight font-semibold text-foreground">{done.title}</h1>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-[13px] text-fg-3 tnum">
            <span>
              {version.files.length} 个文件 · {formatBytes(version.files.reduce((sum, file) => sum + file.size, 0))}
              {target ? null : done.projectId ? ` · 项目 ${projectName.trim()}` : " · 未归入项目"}
            </span>
            <VisibilityBadge visibility={done.visibility} size="sm" />
          </div>
          {!target && done.visibility === "private" && (
            <p className="mt-2 text-xs text-fg-4">当前仅自己和管理员可见，需要给同事看时可在详情页「分享」中对团队开放。</p>
          )}

          <div className="mt-6 flex w-full items-center gap-2 rounded-lg border border-line bg-card px-3 py-2.5 shadow-card">
            <code className="min-w-0 flex-1 truncate text-left font-mono text-[13px] text-copper-text">{url.replace(window.location.origin, "")}</code>
            <CopyButton value={url} withText variant="outline" />
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Link to="/a/$artifactId" params={{ artifactId: done.id }} className={buttonVariants({ size: "lg" })}>
              打开工件
            </Link>
            <Button variant="outline" size="lg" onClick={reset}>
              <RotateCcw aria-hidden="true" />
              继续上传
            </Button>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xs leading-5 text-fg-4">
            {target ? (
              <span>已有的分享链接会自动指向这个新版本。</span>
            ) : (
              <>
                <span>以后要追加版本，让 agent 在项目目录里运行</span>
                <InlineCode>{cliAppend}</InlineCode>
                <CopyButton value={cliAppend} withText variant="ghost" className="h-7 px-1.5 text-xs" />
              </>
            )}
          </div>
        </div>
      </main>
    );
  }

  /* ---------- 上传中 ---------- */
  if (stage === "uploading") {
    const current = progress?.index ?? 0;
    const percent = Math.round((progress?.totalProgress ?? 0) * 100);
    const processing = progress?.phase === "processing";
    const currentEntry = entries[current];
    const shown = entries.length > 80 ? entries.slice(0, 80) : entries;
    return (
      <main className="mx-auto flex w-full max-w-[760px] flex-1 flex-col px-4 py-10 lg:px-6">
        <p className="font-mono text-xs tracking-[0.16em] text-copper-text-dim">{target ? `追加版本 · v${nextVersion}` : "发布"}</p>
        <h1 className="mt-3 font-serif text-[28px] leading-tight font-semibold text-foreground">{processing ? "正在保存" : "正在上传"}</h1>
        <p className="mt-2 text-[13px] text-fg-3 tnum">
          {processing
            ? "文件都传到了，正在归档，马上就好。"
            : `第 ${Math.min(current + 1, entries.length)} / ${entries.length} 个文件${currentEntry ? ` · ${basename(currentEntry.path)}` : ""}`}
        </p>

        <Progress value={percent} className="mt-6 h-2" aria-label="上传进度" />
        <p className="mt-2 text-right text-xs text-fg-3 tnum">{processing ? "" : `${percent}%`}</p>

        <ul className="mt-6 divide-y divide-line overflow-hidden rounded-lg border border-line bg-card shadow-card">
          {shown.map((entry, index) => {
            const state = index < current || processing ? "done" : index === current ? "active" : "waiting";
            return (
              <li key={entry.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                <KindGlyph kind={entry.kind} className={cn("size-4", state === "waiting" && "opacity-50")} />
                <span className={cn("min-w-0 flex-1 truncate font-mono text-xs", state === "waiting" ? "text-fg-4" : "text-fg-2")}>
                  {dirname(entry.path) && <span className="text-fg-4">{dirname(entry.path)}/</span>}
                  {basename(entry.path)}
                </span>
                <span className="w-20 shrink-0 text-right text-xs text-fg-4 tnum">{formatBytes(entry.file.size)}</span>
                <span className="grid w-16 shrink-0 place-items-center justify-items-end">
                  {state === "done" && <Check className="size-4 text-success" aria-label="已完成" />}
                  {state === "active" && <LoaderCircle className="size-4 animate-spin text-copper-text-dim" aria-label="上传中" />}
                  {state === "waiting" && <span className="text-xs text-fg-4">等待</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {entries.length > shown.length && <p className="mt-2 text-center text-xs text-fg-4 tnum">还有 {entries.length - shown.length} 个文件没有列出</p>}

        <div className="mt-8">
          <Button variant="outline" onClick={cancelUpload} disabled={processing}>
            取消上传
          </Button>
        </div>
      </main>
    );
  }

  /* ---------- 编辑 ---------- */
  const hasFiles = entries.length > 0;
  const tagSuggestions = meta.data?.tags ?? [];

  return (
    <main
      className="mx-auto flex w-full max-w-[880px] flex-1 flex-col px-4 pb-32 lg:px-6"
      onDragOver={(event) => {
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="pt-8 lg:pt-10">
        {target ? (
          <Link
            to="/a/$artifactId"
            params={{ artifactId: target.artifact.id }}
            className="inline-flex h-6 items-center gap-1 rounded text-xs text-fg-3 outline-none hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            返回{target.artifact.title}
          </Link>
        ) : (
          <p className="font-mono text-xs tracking-[0.16em] text-copper-text-dim">发布</p>
        )}
        <h1 className="mt-3 font-serif text-[28px] leading-tight font-semibold text-foreground">
          {target ? <>给「{target.artifact.title}」追加版本</> : "上传文件，存成工件。"}
        </h1>
        <p className="mt-2 text-[13px] leading-6 text-fg-3">
          {target ? (
            <>
              当前最新是 v{latestNumber}，这次发布会成为 v{nextVersion}
              {target.shares.some((share) => share.revokedAt === null) ? "，已有的分享链接会自动指向它" : ""}。
              每个版本都是完整的一份文件：新版本只有这次上传的这些，上次没再带的不会带过来。
            </>
          ) : (
            <>拖进文件或整个文件夹，目录结构会保留。发布后生成 v1，之后可以继续追加版本。</>
          )}
        </p>
      </div>

      {/* 选择文件 */}
      {!hasFiles ? (
        <div
          className={cn(
            "mt-8 grid min-h-[260px] place-items-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-200",
            dragging ? "border-copper-300 bg-copper-wash/50" : "border-line-2 bg-card/50 hover:border-line-3",
          )}
        >
          <div className="flex flex-col items-center">
            <div className="grid size-14 place-items-center rounded-2xl border border-copper-line bg-copper-wash text-copper-text [&_svg]:size-6">
              <CloudUpload strokeWidth={1.5} aria-hidden="true" />
            </div>
            <p className="mt-5 font-serif text-lg font-semibold text-foreground">把文件拖到这里</p>
            <p className="mt-1.5 text-[13px] text-fg-3">文件或文件夹都可以，也可以</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Button onClick={() => pick(fileInput)}>
                <Plus aria-hidden="true" />
                选择文件
              </Button>
              <Button variant="outline" onClick={() => pick(folderInput)}>
                <FolderOpen aria-hidden="true" />
                选择文件夹
              </Button>
            </div>
            {limits && (
              <p className="mt-6 text-xs text-fg-4 tnum">
                单个文件不超过 {formatBytes(limits.maxFileSize, 0)} · 每个版本最多 {limits.maxFilesPerVersion} 个文件
              </p>
            )}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "mt-8 flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-[13px] transition-colors duration-200",
            dragging ? "border-copper-300 bg-copper-wash/50 text-copper-text-bright" : "border-line-2 text-fg-3",
          )}
        >
          <CloudUpload className="size-4 shrink-0 text-copper-text-dim" aria-hidden="true" />
          <span>{dragging ? "松手就加进来" : "继续拖文件到这里，或者"}</span>
          <Button variant="outline" size="sm" onClick={() => pick(fileInput)}>
            <Plus aria-hidden="true" />
            添加文件
          </Button>
          <Button variant="outline" size="sm" onClick={() => pick(folderInput)}>
            <FolderOpen aria-hidden="true" />
            添加文件夹
          </Button>
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => addFiles(filesFromFileList(event.target.files ?? []))}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        {...{ webkitdirectory: "" }}
        className="hidden"
        onChange={(event) => addFiles(filesFromFileList(event.target.files ?? []))}
        tabIndex={-1}
        aria-hidden="true"
      />

      {/* 文件清单 */}
      {hasFiles && (
        <section className="mt-5 overflow-hidden rounded-lg border border-line bg-card shadow-card">
          <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <h2 className="text-[13px] font-medium text-fg-2">文件</h2>
            <span className="text-xs text-fg-4 tnum">
              {entries.length} 个 · {formatBytes(totalSize)}
            </span>
            <button
              type="button"
              className="ml-auto rounded px-1.5 text-xs text-fg-3 outline-none hover:text-danger focus-visible:ring-2 focus-visible:ring-ring/60"
              onClick={() => setEntries([])}
            >
              清空
            </button>
          </header>
          <ul className="max-h-[300px] divide-y divide-line overflow-y-auto">
            {entries.map((entry) => (
              <li key={entry.id} className={cn("group flex items-center gap-3 px-4 py-2 text-[13px]", entry.file.size > (limits?.maxFileSize ?? Infinity) && "bg-danger/5")}>
                <KindGlyph kind={entry.kind} className="size-4" />
                <span className={cn("min-w-0 flex-1 truncate font-mono text-xs", entry.path === mainEntry?.path ? "text-copper-text-bright" : "text-fg-2")} title={entry.path}>
                  {dirname(entry.path) && <span className="text-fg-4">{dirname(entry.path)}/</span>}
                  {basename(entry.path)}
                  {entry.path === mainEntry?.path && <span className="ml-2 rounded-[4px] border border-copper-line bg-copper-wash px-1 font-sans text-[10px] leading-[16px] text-copper-text">主文件</span>}
                </span>
                <span className="shrink-0 text-xs text-fg-4 tnum">{formatBytes(entry.file.size)}</span>
                <button
                  type="button"
                  aria-label={`移除 ${entry.path}`}
                  title="移除"
                  onClick={() => setEntries((prev) => prev.filter((item) => item.id !== entry.id))}
                  className="grid size-6 place-items-center rounded-md text-fg-4 outline-none hover:bg-danger/10 hover:text-danger focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {problems.length > 0 && (
            <p className="flex items-start gap-2 border-t border-danger/30 bg-danger/10 px-4 py-2.5 text-xs leading-5 text-danger">
              <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {problems.join("；")}。去掉超限的文件后才能发布。
              </span>
            </p>
          )}
        </section>
      )}

      {/* 信息表单 */}
      {hasFiles && (
        <section className="mt-6 grid gap-5">
          {!target && (
            <Field label="标题" htmlFor="publish-title" required>
              <Input
                id="publish-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setTitleTouched(true);
                }}
                placeholder="这个工件叫什么"
                maxLength={120}
              />
            </Field>
          )}
          {!target && (
            <Field label="描述" htmlFor="publish-description" optional>
              <Textarea
                id="publish-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="一句话说明里面是什么、给谁用"
                className="min-h-[84px]"
                maxLength={500}
              />
            </Field>
          )}

          <div className={target ? "grid gap-5" : "grid gap-5 sm:grid-cols-2"}>
            {!target && (
              <Field label="标签" htmlFor="publish-tags" hint="最多 8 个，方便搜索和筛选">
                <TagsInput id="publish-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
              </Field>
            )}
            <Field label="主文件" htmlFor="publish-main" hint="默认打开的文件，决定预览方式">
              <Select value={mainEntry?.path ?? ""} onValueChange={setMainPath}>
                <SelectTrigger id="publish-main" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {entries.map((entry) => (
                    <SelectItem key={entry.id} value={entry.path}>
                      <KindGlyph kind={entry.kind} className="size-3.5" />
                      <span className="truncate">{entry.path}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {!target && (
            <Field label="可见范围" hint="发布后随时可以在工件详情的「分享」里切换。">
              <div role="radiogroup" aria-label="可见范围" className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      value: "private",
                      label: "仅自己可见",
                      desc: "只有你自己和管理员能看到，适合草稿与个人成果",
                      Icon: Lock,
                    },
                    {
                      value: "team",
                      label: "在团队中开放",
                      desc: "站点内所有登录成员均可查看、评论和追加版本",
                      Icon: Users,
                    },
                  ] as const
                ).map(({ value, label, desc, Icon }) => {
                  const active = visibility === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setVisibility(value);
                        setVisibilityTouched(true);
                      }}
                      className={cn(
                        "flex items-start gap-3 rounded-lg border p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                        active ? "border-copper-line bg-copper-wash/40 text-foreground" : "border-line bg-card/70 text-fg-2 hover:border-line-3",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border",
                          active ? "border-copper-line bg-copper-wash text-copper-text" : "border-line bg-ink-950/40 text-fg-3",
                        )}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-medium">{label}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-fg-3">{desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Field>
          )}

          {!target && (
            <Field
              label="项目"
              htmlFor="publish-project"
              hint="留空则不归入项目"
            >
              <Input
                id="publish-project"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="输入项目名，或从下面选一个"
                list="publish-projects"
                autoComplete="off"
              />
              <datalist id="publish-projects">
                {(meta.data?.projects ?? []).map((project) => (
                  <option key={project.id} value={project.name} />
                ))}
              </datalist>
            </Field>
          )}

          {target && (
            <Field label="版本说明" htmlFor="publish-message" optional hint="这次改了什么，会显示在版本历史里">
              <Input
                id="publish-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder={nextVersion > 1 ? `比如：修正第 3 页的单位` : ""}
                maxLength={200}
              />
            </Field>
          )}
        </section>
      )}

      {/* 底部操作条 */}
      {stage === "edit" && (
        <div className="sticky bottom-0 z-30 -mx-4 mt-10 flex items-center gap-3 border-t border-line bg-ink-900/92 px-4 py-3 backdrop-blur-xl lg:-mx-6 lg:px-6">
          <p className="min-w-0 flex-1 truncate text-[13px] text-fg-3">
            {!hasFiles
              ? "先选好要发布的文件"
              : problems.length > 0
                ? "有文件超出限制，暂时不能发布"
                : target || title.trim()
                  ? target
                    ? `将作为 v${nextVersion} 发布`
                    : "发布后生成 v1"
                  : "填一个标题"}
          </p>
          <Button variant="ghost" onClick={leave}>
            取消
          </Button>
          <Button size="lg" disabled={!canSubmit} onClick={submit}>
            {target ? <FilePlus2 aria-hidden="true" /> : <CloudUpload aria-hidden="true" />}
            {target ? `发布 v${nextVersion}` : "发布"}
          </Button>
        </div>
      )}

    </main>
  );
}
