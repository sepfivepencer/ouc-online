// 浏览器禁止脚本设置 User-Agent，会自动带上 Referer，Nominatim 的规则允许这种方式。
// Node 脚本（scripts/）里没有 Referer，所以显式设置 User-Agent。
export const APP_USER_AGENT = 'ouc-online-voxel/0.3 (+https://github.com/sepfivepencer/ouc-online)';

export function defaultHeaders() {
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  return isBrowser ? {} : { 'User-Agent': APP_USER_AGENT };
}
