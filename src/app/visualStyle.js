// 画风：细腻（平滑模型，默认）或方块（原来的像素体素）。选择只存在这台设备上，网址里的 ?style=voxel 优先。
export const STYLES = { smooth: '细腻', voxel: '方块' };
const KEY = 'visual-style';

/**
 * @param {string} [query] 网址的查询部分
 * @param {Storage} [storage]
 * @returns {'smooth'|'voxel'}
 */
export function currentStyle(query = globalThis.location?.search ?? '', storage = localStore()) {
  const asked = new URLSearchParams(query).get('style');
  if (asked && Object.hasOwn(STYLES, asked)) return asked;
  const saved = storage?.getItem(KEY);
  return saved && Object.hasOwn(STYLES, saved) ? saved : 'smooth';
}

/** 记住选择，并去掉网址里的 ?style=，不然刷新后又变回去 */
export function saveStyle(style, storage = localStore()) {
  storage?.setItem(KEY, style);
  const url = new URL(globalThis.location?.href ?? 'http://localhost/');
  if (!url.searchParams.has('style')) return;
  url.searchParams.delete('style');
  globalThis.history?.replaceState(null, '', url);
}

/** 隐私模式下读 localStorage 可能直接抛错 */
function localStore() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
