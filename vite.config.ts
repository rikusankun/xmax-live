import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 不依赖官方 monorepo 的 workspace 别名，直接吃 npm 上发布的 @xmaxai/web-sdk。
// base 用相对路径，部署到 GitHub Pages 的项目子路径（/仓库名/）也不用改配置。
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: {
    port: 7100,
    strictPort: false,
  },
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 4000,
  },
});
