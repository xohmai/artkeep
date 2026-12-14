import type { Artifact, ShareLink } from "@/lib/types";
import { toast } from "sonner";
import { useDeleteArtifact } from "@/api/queries";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { shareStatus } from "@/lib/share";
import { formatBytes } from "@/lib/utils";

interface DeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  artifact: Artifact;
  shares: ShareLink[];
  /** 删除成功之后要做的事，通常是回到工件库 */
  onDeleted: () => void;
}

/** 删除前把后果说清楚：几个版本、多少文件、几条分享链接会一起撤下。 */
export function DeleteDialog({ open, onOpenChange, artifact, shares, onDeleted }: DeleteDialogProps) {
  const remove = useDeleteArtifact();
  const activeShares = shares.filter((share) => shareStatus(share) === "active").length;
  const fileCount = artifact.versions.reduce((sum, version) => sum + version.files.length, 0);
  const bytes = artifact.versions.reduce((sum, version) => sum + version.files.reduce((total, file) => total + file.size, 0), 0);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>删除「{artifact.title}」？</AlertDialogTitle>
          <AlertDialogDescription className="leading-6">
            会一并删除 {artifact.versions.length} 个版本、{fileCount} 个文件（{formatBytes(bytes)}）和全部评论
            {activeShares > 0 ? `，并撤下 ${activeShares} 条生效中的分享链接` : ""}。删除后无法恢复。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.preventDefault();
              remove.mutate(artifact.id, {
                onSuccess: () => {
                  onOpenChange(false);
                  toast.success(`已删除「${artifact.title}」`);
                  onDeleted();
                },
                onError: (error: Error) => toast.error(error.message || "删除失败，请稍后再试"),
              });
            }}
          >
            {remove.isPending ? "正在删除…" : "删除工件"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
