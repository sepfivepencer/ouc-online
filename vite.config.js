import { defineConfig } from 'vite';

// GitHub Pages 部署在 https://<用户>.github.io/<仓库>/ 下，构建时用 BASE_PATH=/<仓库>/ 指定子路径；本地和 Cloudflare Pages 用根路径。
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900
  },
  server: { port: 5173 }
});
