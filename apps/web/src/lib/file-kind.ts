/* 文件类别：中文名和图标色。图标色只用在类型图标和小标签上，面积很小。
   后缀归到哪一类的判断在共用包里，服务端判定上传文件时用的是同一份。 */

import { contentTypeOf, extOf, isTextLike, kindOf } from "@artkeep/contract";
import type { FileKind } from "./types";

export { contentTypeOf, extOf, isTextLike, kindOf };

export interface FileKindMeta {
  label: string;
  color: string;
}

export const FILE_KINDS: Record<FileKind, FileKindMeta> = {
  markdown: { label: "Markdown", color: "#cdc5b4" },
  pdf: { label: "PDF", color: "#e8786b" },
  image: { label: "图片", color: "#c9a9e8" },
  html: { label: "HTML", color: "#e9a86b" },
  csv: { label: "CSV", color: "#a7cb8b" },
  json: { label: "JSON", color: "#e6c46c" },
  text: { label: "文本", color: "#a8a39a" },
  code: { label: "代码", color: "#8dbfc9" },
  docx: { label: "Word", color: "#8fb8e2" },
  xlsx: { label: "Excel", color: "#93c47d" },
  pptx: { label: "PPT", color: "#f0986a" },
  audio: { label: "音频", color: "#e59aac" },
  video: { label: "视频", color: "#e59aac" },
  other: { label: "文件", color: "#8f897f" },
};
