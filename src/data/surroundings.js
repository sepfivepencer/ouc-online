// 学校外围数据（真实地形、海岸线、招牌环境）。只有内置学校有，其他学校返回 null，外围用平地。
const files = import.meta.glob('/data/schools/*/surroundings.json', { query: '?url', import: 'default' });

export async function loadSurroundings(campus, { signal } = {}) {
  const getUrl = files[`/data/schools/${campus.id}/surroundings.json`];
  if (!getUrl) return null;
  try {
    const res = await fetch(await getUrl(), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn('[外围] 加载失败，使用平地：', err.message);
    return null;
  }
}
