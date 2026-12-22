// 打开一所学校：内置学校读网站上的文件（断网时用本地缓存），其他学校缓存优先，最后联网导入。
import { getCachedCampus, putCachedCampus, pushRecent, getCachedRaw, putCachedRaw } from '../data/cache.js';
import { osmToCampus, CONVERTER_VERSION } from '../data/osmToCampus.js';
import { loadBuiltinCampus } from '../data/builtinSchools.js';
import { importSchool } from '../data/importSchool.js';
import { validateCampus } from '../data/validateCampus.js';
import { lookupSchool } from '../data/nominatim.js';
import { orAbort } from '../data/progress.js';
import { account } from './account.js';

/**
 * @param {{id:string, name?:string, city?:string, country?:string}} school 搜索候选、内置条目、最近访问或分享链接（只有 id）
 * @param {{onProgress?:(text:string, fraction?:number)=>void, onWarning?:(m:string)=>void, forceRefresh?:boolean, signal?:AbortSignal}} [opts]
 *   onProgress 的 fraction 是 0~1；signal 取消时抛出 AbortError，不写缓存
 */
export async function openSchool(school, opts = {}) {
  const say = opts.onProgress || (() => {});
  const { signal } = opts;
  // 内置学校不能先看缓存，否则打开过的人永远拿不到更新后的数据。不是内置学校时这里直接返回 null，不联网
  let campus = await loadBuiltinCampus(school.id, { signal }).catch(() => null);
  if (campus) say('读取内置数据…', 1);
  if (!campus && !opts.forceRefresh) {
    campus = await getCachedCampus(school.id);
    if (campus) say('从本地缓存读取…', 1);
  }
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
  signal?.throwIfAborted();
  if (!campus) {
    const result = await importSchool(await withBounds(school, { say, signal }), { onProgress: say, signal });
    campus = result.campus;
    await putCachedRaw(campus.id, { raw: result.raw, school: result.schoolInfo, bounds: result.bounds }).catch((e) =>
      console.warn('[cache] 原始数据写入失败', e),
    );
    if (result.clamped) {
      opts.onWarning?.(
        `校园范围约 ${Math.round(result.extent.width)}×${Math.round(result.extent.height)} 米，过大，只导入了中心 3 公里范围。`,
      );
    }
  }
  const { ok, errors } = validateCampus(campus);
  if (!ok) throw new Error(`校园数据格式不正确：${errors[0]}`);
  signal?.throwIfAborted();
  await putCachedCampus(campus).catch((e) => console.warn('[cache] 写入失败', e));
  await pushRecent(campus).catch(() => {});
  account.schoolVisited(campus);
  return campus;
}

/** 下载需要校园范围。最近访问和分享链接里只有编号，按编号查回来 */
async function withBounds(school, { say, signal }) {
  if ('bbox' in school) return school;
  say('正在查找这所学校…', 0);
  const search = lookupSchool(school.id, { onStatus: say });
  const found = await (signal ? orAbort(search, signal) : search);
  if (!found) throw new Error('找不到这所学校，请回首页重新搜索');
  return { ...found, name: school.name ?? found.name };
}
