// 完整导入流程：Overpass 查询 -> campus.json -> ajv 校验
import { fetchCampusRaw } from './overpass.js';
import { osmToCampus } from './osmToCampus.js';
import { validateCampus } from './validateCampus.js';
import { scaleProgress } from './progress.js';

/**
 * @param {import('./nominatim.js').SchoolCandidate & {id:string}} school
 * @param {{maxExtent?:number, fetchImpl?:typeof fetch, signal?:AbortSignal, onProgress?:(text:string, fraction?:number)=>void}} [opts]
 *   onProgress 的 fraction 是 0~1；取消（signal）时抛出 AbortError
 */
export async function importSchool(school, opts = {}) {
  const say = opts.onProgress || (() => {});
  const {
    raw,
    bounds,
    usedArea,
    school: resolved,
  } = await fetchCampusRaw(school, { ...opts, onProgress: scaleProgress(say, 0, 0.92) });
  opts.signal?.throwIfAborted();
  say(`已下载 ${raw.elements?.length ?? 0} 个要素，正在转换…`, 0.95);
  // 选中的是公交站等点时 resolved 换成了附近的校园边界；id 和名称保持用户选的
  const schoolInfo = { ...resolved, id: school.id, name: school.name };
  const campus = osmToCampus(raw, schoolInfo, bounds);
  const { ok, errors } = validateCampus(campus);
  if (!ok) throw new Error(`campus.json 校验失败：\n${errors.join('\n')}`);
  return {
    campus,
    raw,
    schoolInfo,
    bounds,
    clamped: bounds.clamped,
    extent: { width: bounds.width, height: bounds.height },
    usedArea,
    school: resolved,
  };
}
