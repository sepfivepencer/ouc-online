// 按需加载地标：只有选中某所学校时才下载它的 manifest 和 .vox 文件。
// 任何一步失败都只在控制台警告，保留自动生成的建筑，不会中断加载。
import { validateManifest } from './manifest.js';
import { MAX_FILE_BYTES } from './manifest.js';

const manifests = import.meta.glob('/data/landmarks/*/manifest.json', { import: 'default' });
const voxFiles = import.meta.glob('/data/landmarks/*/*.vox', { query: '?url', import: 'default' });

/** 找到这所学校的 manifest：目录名 = 学校 id，或 manifest.osm 和学校的 OSM 对象一致 */
async function findManifest(campus) {
  const direct = manifests[`/data/landmarks/${campus.id}/manifest.json`];
  if (direct) return { dir: campus.id, manifest: await direct() };
  const osmKey = campus.osm ? `${campus.osm.type}/${campus.osm.id}` : null;
  if (!osmKey) return null;
  for (const [path, load] of Object.entries(manifests)) {
    const m = await load();
    if (m.osm === osmKey) return { dir: path.split('/')[3], manifest: m };
  }
  return null;
}

/**
 * @param {object} campus
 * @param {{signal?:AbortSignal}} [opts] 取消时抛出 AbortError
 * @returns {Promise<{landmarks: Array<{entry:object, buffer:ArrayBuffer}>, warnings: string[], spawn?: {lat:number, lon:number, facing:number}}>}
 */
export async function loadLandmarksFor(campus, { signal } = {}) {
  const warnings = [];
  let found;
  try {
    found = await findManifest(campus);
  } catch (err) {
    return { landmarks: [], warnings: [`[地标] manifest 读取失败：${err.message}`] };
  }
  if (!found) return { landmarks: [], warnings };
  const errors = validateManifest(found.manifest);
  if (errors.length) {
    return {
      landmarks: [],
      warnings: [`[地标] data/landmarks/${found.dir}/manifest.json 不符合规范，已跳过：\n  ${errors.join('\n  ')}`],
    };
  }
  // 同时下载，结果仍按 manifest 里的顺序排列（靠后的地标盖住靠前的）
  const loaded = await Promise.all(
    found.manifest.landmarks
      .filter((e) => e.enabled !== false)
      .map(async (entry) => {
        const getUrl = voxFiles[`/data/landmarks/${found.dir}/${entry.file}`];
        if (!getUrl) {
          warnings.push(`[地标 ${entry.id}] 找不到文件 data/landmarks/${found.dir}/${entry.file}`);
          return null;
        }
        try {
          const res = await fetch(await getUrl(), { signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buffer = await res.arrayBuffer();
          if (buffer.byteLength > MAX_FILE_BYTES) warnings.push(`[地标 ${entry.id}] 文件超过 1 MB`);
          return { entry, buffer };
        } catch (err) {
          if (signal?.aborted) throw err;
          warnings.push(`[地标 ${entry.id}] 下载失败，保留自动生成的建筑：${err.message}`);
          return null;
        }
      }),
  );
  const landmarks = loaded.filter(Boolean);
  return { landmarks, warnings, spawn: found.manifest.spawn };
}
