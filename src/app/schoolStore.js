// 打开一所学校：缓存优先，其次内置数据，最后联网导入。
import { getCachedCampus, putCachedCampus, pushRecent, getCachedRaw, putCachedRaw } from '../data/cache.js';
import { osmToCampus, CONVERTER_VERSION } from '../data/osmToCampus.js';
import { loadBuiltinCampus } from '../data/builtinSchools.js';
import { importSchool } from '../data/importSchool.js';
import { validateCampus } from '../data/validateCampus.js';

/**
 * @param {{id:string, name:string, city?:string, country?:string}} school 搜索候选、内置条目或最近访问
 * @param {{onProgress?:(text:string, fraction?:number)=>void, onWarning?:(m:string)=>void, forceRefresh?:boolean, signal?:AbortSignal}} [opts]
 *   onProgress 的 fraction 是 0~1；signal 取消时抛出 AbortError，不写缓存
 */
export async function openSchool(school, opts = {}) {
  const say = opts.onProgress || (() => {});
  const { signal } = opts;
  let campus = opts.forceRefresh ? null : await getCachedCampus(school.id);
  if (campus) say('从本地缓存读取…', 1);
  // 转换规则升级过：用本地存的原始数据重算，不用重新下载
  if (campus && (campus.converterVersion ?? 1) < CONVERTER_VERSION) {
    const saved = await getCachedRaw(school.id).catch(() => null);
    if (saved) {
      say('地图规则已更新，正在用本地数据重新生成…', 1);
      const fetchedAt = campus.fetchedAt;
      campus = osmToCampus(saved.raw, saved.school, saved.bounds);
      if (fetchedAt) campus.fetchedAt = fetchedAt;
    }
  }
  if (!campus) {
    campus = await loadBuiltinCampus(school.id).catch(() => null);
    if (campus) say('读取内置数据…', 1);
  }
  signal?.throwIfAborted();
  if (!campus) {
    if (!('bbox' in school)) throw new Error('本地没有这所学校的数据，请重新搜索');
    const result = await importSchool(school, { onProgress: say, signal });
    campus = result.campus;
    await putCachedRaw(campus.id, { raw: result.raw, school: result.schoolInfo, bounds: result.bounds }).catch((e) => console.warn('[cache] 原始数据写入失败', e));
    if (result.clamped) {
      opts.onWarning?.(`校园范围约 ${Math.round(result.extent.width)}×${Math.round(result.extent.height)} 米，过大，只导入了中心 3 公里范围。`);
    }
  }
  const { ok, errors } = validateCampus(campus);
  if (!ok) throw new Error(`校园数据格式不正确：${errors[0]}`);
  signal?.throwIfAborted();
  await putCachedCampus(campus).catch((e) => console.warn('[cache] 写入失败', e));
  await pushRecent(campus).catch(() => {});
  return campus;
}
