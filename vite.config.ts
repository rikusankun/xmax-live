import { defineConfig } from "vite";

// base 用相对路径，部署到 GitHub Pages 的项目子路径（/仓库名/）也不用改配置。
export default defineConfig({
  base: "./",
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 4000,
  },
});
