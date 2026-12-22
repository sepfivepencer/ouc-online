import { defineConfig } from 'vite';

// GitHub Pages 用自定义域名 https://gtaschool.tech（根路径）；如需部署到 https://<用户>.github.io/<仓库>/ 这类子路径，构建时用 BASE_PATH=/<仓库>/ 指定。
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
  server: { port: 5173 },
});
