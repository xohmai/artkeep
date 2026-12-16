// 打包命令行。源码用的是 Node 原生支持的 TypeScript 写法，开发的时候直接跑；
// 但 Node 不给 node_modules 里的 .ts 文件剥类型，所以 npm 装下来的必须是打好的 JS。
// @artkeep/contract 不单独发布，一起打进产物；其余三个依赖在 npm 上有，安装时一起装。
import { build } from "esbuild";

await build({
  entryPoints: ["src/cli.ts"],
  outfile: "dist/cli.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["@modelcontextprotocol/sdk", "zod", "commander"],
  logLevel: "info",
});
