// Worker 入口。逻辑在 core.js 和 auth.js（方便测试）。
import { handle } from './core.js';

export default { fetch: (request, env) => handle(request, env) };
