import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900
  },
  server: {
    port: 5173,
    // 开发时把接口请求转给 server.js（npm run dev 会同时启动它）
    proxy: { '/api': 'http://localhost:3000' }
  }
});
