// 内置学校：预生成的 campus.json 随站点一起发布，完全离线也能演示。
// import.meta.glob 让 Vite 把每个文件作为独立资源打包，选中时才下载。
const files = import.meta.glob('/data/schools/*/campus.json', { query: '?url', import: 'default' });

export const BUILTIN_SCHOOLS = [
  { id: 'tsinghua', name: '清华大学', city: '北京', country: '中国' },
  { id: 'ouc-west', name: '中国海洋大学 西海岸校区', city: '青岛', country: '中国' },
].filter((s) => files[`/data/schools/${s.id}/campus.json`]);

/**
 * @param {string} id
 * @param {{signal?:AbortSignal}} [opts]
 * @returns {Promise<object|null>} 不是内置学校时返回 null；下载失败时抛错
 */
export async function loadBuiltinCampus(id, { signal } = {}) {
  const getUrl = files[`/data/schools/${id}/campus.json`];
  if (!getUrl) return null;
  const res = await fetch(await getUrl(), { signal });
  if (!res.ok) throw new Error(`内置数据加载失败：HTTP ${res.status}`);
  return res.json();
}
