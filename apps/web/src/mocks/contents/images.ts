/* 演示图片：五张手绘 SVG，作为字符串内嵌，供文档与图片预览复用。 */

import type { SvgContent } from "./types";
import revenueBar from "./raw/svg/revenue-bar.svg?raw";
import pipeArchitecture from "./raw/svg/pipe-architecture.svg?raw";
import heroMockV1 from "./raw/svg/hero-mock-v1.svg?raw";
import heroMockV2 from "./raw/svg/hero-mock-v2.svg?raw";
import heroMockV4 from "./raw/svg/hero-mock-v4.svg?raw";

export const IMAGES = {
  "img:revenue-bar": { kind: "image", svg: revenueBar },
  "img:pipe-architecture": { kind: "image", svg: pipeArchitecture },
  "img:hero-mock-v1": { kind: "image", svg: heroMockV1 },
  "img:hero-mock-v2": { kind: "image", svg: heroMockV2 },
  "img:hero-mock-v4": { kind: "image", svg: heroMockV4 },
} satisfies Record<string, SvgContent>;
