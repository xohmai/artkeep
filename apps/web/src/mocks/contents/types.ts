/* 演示内容的数据形状。接入服务端后，这些内容由真实文件解析而来，形状可以保留。 */

export type DocHeadingLevel = "h1" | "h2" | "h3";

export type DocAlign = "left" | "center" | "right";

export type DocBlock =
  | { type: DocHeadingLevel; text: string }
  | { type: "p"; text: string }
  | { type: "quote"; text: string; cite?: string }
  | { type: "list"; ordered?: boolean; items: string[] }
  | { type: "table"; head: string[]; rows: (string | number)[][]; align?: DocAlign[]; note?: string }
  | { type: "callout"; tone: "info" | "warning" | "success"; title?: string; text: string }
  | { type: "image"; contentId: string; caption?: string }
  | { type: "code"; lang: string; code: string }
  | { type: "kv"; items: { label: string; value: string }[] };

/** Word 和 PDF：按页组织的文档，每一页渲染成一张纸。 */
export interface DocContent {
  kind: "doc";
  pages: DocBlock[][];
}

/** 单元格：字面量，或者带公式的单元格（f 是公式，v 是算出来的值）。 */
export type Cell = string | number | boolean | null | { f: string; v: number | string };

export interface Sheet {
  name: string;
  /** rows[r][c]，允许参差不齐 */
  rows: Cell[][];
  /** 列宽，单位是「字符数」，缺省 12 */
  widths?: number[];
  /** 冻结的行数（不含表头之外的其它设置） */
  freeze?: number;
}

export interface SheetContent {
  kind: "sheet";
  sheets: Sheet[];
}

export interface TextContent {
  kind: "text";
  text: string;
}

export interface HtmlContent {
  kind: "html";
  html: string;
}

export interface SvgContent {
  kind: "image";
  svg: string;
}

export type MockContent = DocContent | SheetContent | TextContent | HtmlContent | SvgContent;

export type MockContentKind = MockContent["kind"];
