// 开发模式：同时启动后端（node --watch server.js，端口 3000）和 Vite 前端（端口 5173，/api 代理到后端）。
// 打开 http://localhost:5173 即可。Ctrl+C 一起退出。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

// server.js 启动时要求 dist/index.html 存在；开发模式下页面由 Vite 提供，放一个占位文件即可
if (!existsSync('dist/index.html')) {
  mkdirSync('dist', { recursive: true });
  writeFileSync('dist/index.html', '<!doctype html><p>开发模式请访问 <a href="http://localhost:5173">localhost:5173</a></p>');
}

const procs = [
  spawn(process.execPath, ['--watch', '--no-warnings', 'server.js'], { stdio: 'inherit' }),
  spawn('npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' }),
];
const stop = () => { procs.forEach((p) => p.kill()); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => { if (code) stop(); }));
