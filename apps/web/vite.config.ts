import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [tanstackRouter(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      // 本地开发时接口在同机 8787 端口的服务端上。Host 头原样透传：服务端靠它核对请求是不是从本站发出的
      "/api": { target: "http://127.0.0.1:8787" },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // 框架代码各自成块：应用代码改动后，浏览器还能沿用缓存的那几份
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "react";
          if (/[\\/]node_modules[\\/]@tanstack[\\/]/.test(id)) return "tanstack";
          if (/[\\/]node_modules[\\/](@radix-ui|radix-ui)[\\/]/.test(id)) return "radix";
          return undefined;
        },
      },
    },
  },
});
