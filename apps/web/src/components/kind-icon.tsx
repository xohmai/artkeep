import {
  Braces,
  Code2,
  File,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
  Table2,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { FileKind } from "@/lib/types";
import { FILE_KINDS, extOf } from "@/lib/file-kind";
import { cn } from "@/lib/utils";

export const KIND_ICON: Record<FileKind, LucideIcon> = {
  markdown: FileText,
  pdf: FileText,
  image: FileImage,
  html: Code2,
  csv: Table2,
  json: Braces,
  text: File,
  code: FileCode,
  docx: FileText,
  xlsx: FileSpreadsheet,
  pptx: Presentation,
  audio: File,
  video: File,
  other: File,
};

export function kindStyle(kind: FileKind): CSSProperties {
  // 实际显示的颜色由样式表里的 --kind-fg 决定：浅色主题下会压暗一档
  return { "--kind": FILE_KINDS[kind]?.color ?? FILE_KINDS.other.color } as CSSProperties;
}

interface KindIconProps {
  kind: FileKind;
  /** 文件名或路径，用来显示后缀 */
  path?: string;
  size?: "sm" | "default" | "lg";
  className?: string;
  /** 传了后缀就显示在图标下方，适合大尺寸 */
  showExt?: boolean;
}

/** 带底色的类型图标。 */
export function KindIcon({ kind, path, size = "default", className, showExt }: KindIconProps) {
  const Icon = KIND_ICON[kind] ?? File;
  const sized = size === "sm" ? "size-7 rounded-[7px] [&_svg]:size-3.5" : size === "lg" ? "size-12 rounded-xl [&_svg]:size-5" : "size-9 rounded-md [&_svg]:size-4";
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center border", sized, showExt && "pb-2", className)}
      style={kindStyle(kind)}
      aria-hidden="true"
    >
      <Icon strokeWidth={1.75} />
      {showExt && path && (
        <span className="absolute inset-x-0 bottom-0.5 text-center font-mono text-[9px] font-semibold leading-none tracking-wide">
          {extOf(path)}
        </span>
      )}
    </span>
  );
}

/** 只有图标，不上底色。 */
export function KindGlyph({ kind, className }: { kind: FileKind; className?: string }) {
  const Icon = KIND_ICON[kind] ?? File;
  return <Icon strokeWidth={1.75} className={cn("kind-color size-4 shrink-0", className)} style={kindStyle(kind)} aria-hidden="true" />;
}
