import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { ArtifactDetail, UpdateArtifactInput } from "@/lib/types";
import { useLibraryMeta, useUpdateArtifact } from "@/api/queries";
import { Field } from "@/components/field";
import { TagsInput } from "@/components/publish/tags-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface EditArtifactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: ArtifactDetail;
}

/** 编辑工件的标题、描述、标签和所属项目。不影响版本号和文件快照。 */
export function EditArtifactDialog({ open, onOpenChange, detail }: EditArtifactDialogProps) {
  const artifact = detail.artifact;
  const meta = useLibraryMeta();
  const update = useUpdateArtifact(artifact.id);
  const [title, setTitle] = useState(artifact.title);
  const [description, setDescription] = useState(artifact.description);
  const [tags, setTags] = useState<string[]>(artifact.tags);
  const [projectName, setProjectName] = useState(detail.projectName ?? "");

  // 每次打开都回到当前最新值
  useEffect(() => {
    if (open) {
      setTitle(artifact.title);
      setDescription(artifact.description);
      setTags([...artifact.tags]);
      setProjectName(detail.projectName ?? "");
    }
  }, [open, artifact.title, artifact.description, artifact.tags, detail.projectName]);

  const trimmedTitle = title.trim();
  const trimmedDescription = description.trim();
  const trimmedProject = projectName.trim();
  const currentProject = detail.projectName ?? "";

  const titleChanged = trimmedTitle !== artifact.title;
  const descriptionChanged = trimmedDescription !== artifact.description;
  const tagsChanged = tags.length !== artifact.tags.length || tags.some((tag, index) => tag !== artifact.tags[index]);
  const projectChanged = trimmedProject !== currentProject;
  const hasChanges = titleChanged || descriptionChanged || tagsChanged || projectChanged;
  const canSave = trimmedTitle.length > 0 && hasChanges && !update.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const patch: UpdateArtifactInput = {};
    if (titleChanged) patch.title = trimmedTitle;
    if (descriptionChanged) patch.description = trimmedDescription;
    if (tagsChanged) patch.tags = tags;
    if (projectChanged) patch.projectName = trimmedProject;
    update.mutate(patch, {
      onSuccess: () => {
        onOpenChange(false);
        toast.success("工件信息已更新");
      },
      onError: (error: Error) => toast.error(error.message || "更新失败，请稍后再试"),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>编辑工件信息</DialogTitle>
          <DialogDescription>修改标题、描述、标签或所属项目，不会生成新版本，也不影响固定链接和已有分享。</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <Field label="标题" htmlFor="edit-artifact-title" required>
            <Input
              id="edit-artifact-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="这个工件叫什么"
              maxLength={120}
              autoFocus
            />
          </Field>

          <Field label="描述" htmlFor="edit-artifact-description" optional>
            <Textarea
              id="edit-artifact-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="一句话说明里面是什么、给谁用"
              className="min-h-[84px]"
              maxLength={500}
            />
          </Field>

          <Field label="标签" htmlFor="edit-artifact-tags" hint="最多 8 个，回车或逗号添加">
            <TagsInput id="edit-artifact-tags" value={tags} onChange={setTags} suggestions={meta.data?.tags ?? []} />
          </Field>

          <Field label="项目" htmlFor="edit-artifact-project" hint="留空则不归入项目">
            <Input
              id="edit-artifact-project"
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder="输入项目名，或从下面选一个"
              list="edit-artifact-projects"
              maxLength={60}
              autoComplete="off"
            />
            <datalist id="edit-artifact-projects">
              {(meta.data?.projects ?? []).map((project) => (
                <option key={project.id} value={project.name} />
              ))}
            </datalist>
          </Field>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={update.isPending}>
              取消
            </Button>
            <Button type="submit" disabled={!canSave}>
              {update.isPending ? "正在保存…" : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
