import { defineConfig } from "drizzle-kit";

// 表结构改动之后运行 `pnpm db:generate`，生成的迁移放在 drizzle/ 里，服务端启动时自动执行
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
