// 完整导入流程：Overpass 查询 -> campus.json -> ajv 校验
import { fetchCampusRaw } from './overpass.js';
import { osmToCampus } from './osmToCampus.js';
import { validateCampus } from './validateCampus.js';

/**
 * @param {import('./nominatim.js').SchoolCandidate & {id:string}} school
 * @param {{maxExtent?:number, fetchImpl?:typeof fetch, signal?:AbortSignal, onProgress?:(msg:string)=>void}} [opts]
 */
export async function importSchool(school, opts = {}) {
  const say = opts.onProgress || (() => {});
  say('正在从 OpenStreetMap 下载校园数据…');
  const { raw, bounds, usedArea } = await fetchCampusRaw(school, opts);
  say(`已下载 ${raw.elements?.length ?? 0} 个要素，正在转换…`);
  const campus = osmToCampus(raw, school, bounds);
  const { ok, errors } = validateCampus(campus);
  if (!ok) throw new Error(`campus.json 校验失败：\n${errors.join('\n')}`);
  return { campus, clamped: bounds.clamped, extent: { width: bounds.width, height: bounds.height }, usedArea };
}
