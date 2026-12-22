// 只为按需加载：import('./schoolAliases.json', { with: … }) 在 Vite 开发服务器里会报 MIME 类型错误，静态 import 没有这个问题。
import table from './schoolAliases.json' with { type: 'json' };
export default table;
