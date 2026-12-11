// Worker 入口。workerd 要求入口文件只导出处理函数，逻辑都在 core.js（也方便测试）。
import { handle } from './core.js';

export default { fetch: (request, env) => handle(request, env) };
