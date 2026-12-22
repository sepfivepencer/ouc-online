// 内置学校的附加数据（data/schools/<id>/*.json）：地形海岸、校外街区、真实树木、本地鸟和植物。
// 只有内置学校有；其他学校返回 null，调用方用通用的替代。
const files = import.meta.glob(
  [
    '/data/schools/*/surroundings.json',
    '/data/schools/*/district.json',
    '/data/schools/*/trees.json',
    '/data/schools/*/nature.json',
  ],
  { query: '?url', import: 'default' },
);

/** @param {'surroundings'|'district'|'trees'|'nature'} kind */
export async function loadSchoolFile(campus, kind, { signal } = {}) {
  const getUrl = files[`/data/schools/${campus.id}/${kind}.json`];
  if (!getUrl) return null;
  try {
    const res = await fetch(await getUrl(), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn(`[${kind}] 加载失败，用通用的替代：`, err.message);
    return null;
  }
}
