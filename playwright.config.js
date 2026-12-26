// 浏览器冒烟测试：打开打包后的网站（dist/），所以要先 npm run build。
import { defineConfig } from '@playwright/test';

const PORT = 4179;

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 180_000, // 没有显卡时由 CPU 画 3D，打开一所学校要二十秒左右
  retries: process.env.CI ? 1 : 0,
  workers: 1, // 两项同时画 3D 会互相拖慢，GitHub 的机器上会超时
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 640, height: 400 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] }, // 允许没有显卡的机器用 CPU 跑 WebGL
  },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT },
});
