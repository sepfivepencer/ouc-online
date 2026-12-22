import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  // const { 不要的, ...其余 } = obj 这种写法是故意的
  { rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  { files: ['src/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['worker/**/*.js', 'api/**/*.js'], languageOptions: { globals: globals.serviceworker } },
  // Cloudflare 才有的两个：聊天室和私聊用
  {
    files: ['api/room.js', 'api/inbox.js'],
    languageOptions: { globals: { WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly' } },
  },
  {
    files: ['tests/**/*.js', 'scripts/**/*.mjs', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
