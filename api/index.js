// Worker 入口。逻辑在 core.js、auth.js 和 room.js（方便测试）。
import { handle } from './core.js';

export { Inbox } from './inbox.js';
export { Room } from './room.js';
export default { fetch: (request, env) => handle(request, env) };
