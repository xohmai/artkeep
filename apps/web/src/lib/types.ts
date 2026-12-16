/* 领域类型在共用的 @artkeep/contract 里，网页、服务端、CLI 和 MCP 用的是同一份。
   这里原样转出，页面继续从 @/lib/types 取；再补上只有网页上传时才用到的几个类型。 */

export type * from "@artkeep/contract/types";

/** 发布时要上传的一个文件：浏览器里的原始文件，加上它在版本里的相对路径 */
export interface UploadFileInput {
  path: string;
  file: File;
}

export interface CreateArtifactInput {
  title: string;
  description: string;
  tags: string[];
  /** 项目名；空字符串表示不归入项目 */
  projectName: string;
  /** 可见范围；不传则按站点默认设置 */
  visibility?: import("@artkeep/contract/types").Visibility;
  mainPath: string;
  files: UploadFileInput[];
}

export interface AppendVersionInput {
  message: string;
  mainPath?: string;
  /** 基于哪个版本追加。期间别人发过新版本的话，服务端会拒绝 */
  baseline: number;
  files: UploadFileInput[];
}

export interface ProgressEvent {
  /** 当前传到第几个文件（从 0 开始） */
  index: number;
  /** 当前文件 0–1 */
  fileProgress: number;
  /** 整体 0–1 */
  totalProgress: number;
  /** uploading：还在传；processing：传完了，服务端正在入库 */
  phase: "uploading" | "processing";
}
