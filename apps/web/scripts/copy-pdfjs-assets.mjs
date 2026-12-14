// pdf.js 的解码在 worker 里做，但有几样资源不在 JS 包里：中文等字体的映射表（cmaps）、
// 没内嵌字体时用的标准字体（standard_fonts）、部分图片格式的解码器（wasm）。
// 开发和构建前从依赖里拷到 public/pdfjs/，线上按 /pdfjs/… 这个地址取（见 src/components/viewers/doc-viewer.tsx）。
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const source = dirname(require.resolve("pdfjs-dist/package.json"));
const target = fileURLToPath(new URL("../public/pdfjs", import.meta.url));

mkdirSync(target, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  // 每次都整个重拷，换 pdfjs 的版本之后不会留下旧文件
  rmSync(join(target, dir), { recursive: true, force: true });
  cpSync(join(source, dir), join(target, dir), { recursive: true });
}
console.log(`pdf.js 的资源已拷到 ${target}`);
