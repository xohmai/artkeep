/* 演示内容的总表：种子数据里的 contentId 都到这里来取。 */

import type { MockContent } from "./types";
import { DOCS } from "./docs";
import { SHEETS } from "./sheets";
import { IMAGES } from "./images";
import { HTMLS, TEXTS } from "./texts";

export const contents: Record<string, MockContent> = {
  ...DOCS,
  ...SHEETS,
  ...IMAGES,
  ...TEXTS,
  ...HTMLS,
} as Record<string, MockContent>;

export type * from "./types";
