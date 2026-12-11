// 按学校名搜索（Nominatim）。规则：每秒最多 1 次请求；只在用户提交时搜索，不做输入即搜。
import { createRateLimiter } from './rateLimit.js';
import { defaultHeaders } from './http.js';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const limit = createRateLimiter(1100);
const SCHOOL_TYPES = new Set(['university', 'college', 'school']);

/**
 * @typedef {Object} SchoolCandidate
 * @property {string} id        形如 r7469216（osm 类型首字母 + osm id）
 * @property {string} name
 * @property {string} city
 * @property {string} country
 * @property {string} displayName
 * @property {number} lat
 * @property {number} lon
 * @property {{south:number, north:number, west:number, east:number}} bbox
 * @property {{type:'node'|'way'|'relation', id:number}} osm
 * @property {boolean} isSchool
 * @property {string} [kind]   Nominatim 的 type（university、bus_stop…）
 */

// Nominatim 对中文校名的匹配不稳定：同一个名字有时只返回公交站，有时什么都没有。
// 所以按需追加几种查询（结构化 amenity=、加上城市名），合并去重后再排序。
const CITY_PREFIXES = ['北京', '上海', '天津', '重庆', '南京', '武汉', '西安', '成都', '广州', '杭州', '长沙', '大连', '哈尔滨',
  '兰州', '厦门', '合肥', '济南', '青岛', '沈阳', '长春', '深圳', '苏州', '郑州', '昆明', '福州', '南昌', '太原', '石家庄',
  '贵阳', '南宁', '海口', '乌鲁木齐', '呼和浩特', '银川', '西宁', '拉萨', '浙江', '江苏', '山东', '四川', '湖南', '湖北',
  '吉林', '辽宁', '黑龙江', '河北', '河南', '山西', '陕西', '安徽', '福建', '广东', '广西', '云南', '贵州', '甘肃', '江西', '东北', '华东', '华南', '华中', '西北', '西南'];
const CJK = /[\u3400-\u9fff]/;

/** 按名称搜索学校；最多 3 次请求（受 1 次/秒限速） */
export async function searchSchools(query, { fetchImpl = fetch, language = 'zh-CN,en' } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const run = async (params) => {
    const url = `${ENDPOINT}?${new URLSearchParams({ format: 'jsonv2', addressdetails: '1', limit: '10', 'accept-language': language, ...params })}`;
    let res;
    try {
      res = await limit(() => fetchImpl(url, { headers: defaultHeaders(), signal: timeoutSignal(20_000) }));
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new Error('搜索服务（Nominatim）20 秒内没有响应，请稍后再试');
      throw new Error('连不上搜索服务（Nominatim），请检查网络后再试');
    }
    if (res.status === 429) throw new Error('搜索太频繁了，请等几秒再试');
    if (!res.ok) throw new Error(`搜索服务（Nominatim）出错：HTTP ${res.status}`);
    return res.json();
  };
  const raw = await run({ q });
  const good = () => rankCandidates(parseCandidates(raw), q).some((c) => isCampusMatch(c, q));
  if (CJK.test(q) && !good()) {
    raw.push(...(await run({ amenity: q })));
    const city = CITY_PREFIXES.find((c) => q.startsWith(c) && q.length > c.length + 1);
    if (city && !good()) raw.push(...(await run({ q: `${q} ${city}` })));
  }
  return rankCandidates(parseCandidates(raw), q);
}

/** 超时信号；老浏览器没有 AbortSignal.timeout 时就不设超时 */
function timeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

const TRANSIT = new Set(['bus_stop', 'station', 'stop', 'platform', 'stop_position', 'halt', 'subway_entrance', 'tram_stop']);

/** 是不是「名字对得上的校园边界」 */
function isCampusMatch(c, q) {
  return c.isSchool && c.osm.type !== 'node' && c.name.includes(q);
}

/**
 * 去重并排序：名字匹配的校园边界 > 其他学校 > 其他；公交站、地铁站排最后。
 * @param {SchoolCandidate[]} list
 */
export function rankCandidates(list, q = '') {
  const seen = new Set();
  const uniq = list.filter((c) => !seen.has(c.id) && seen.add(c.id));
  const score = (c) => {
    let s = 0;
    if (c.isSchool) s += 4;
    if (c.osm.type !== 'node') s += 2;
    if (q && c.name.includes(q)) s += 3;
    if (q && c.name === q) s += 1;
    if (TRANSIT.has(c.kind)) s -= 8;
    return s;
  };
  return uniq.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}

export function parseCandidates(list) {
  const out = list.map((r) => {
    const a = r.address || {};
    const [s, n, w, e] = (r.boundingbox || []).map(Number);
    const isSchool = SCHOOL_TYPES.has(r.type);
    return {
      id: `${r.osm_type[0]}${r.osm_id}`,
      name: r.name || r.display_name.split(',')[0],
      city: a.city || a.town || a.county || a.state || '',
      country: a.country || '',
      displayName: r.display_name,
      lat: Number(r.lat),
      lon: Number(r.lon),
      bbox: { south: s, north: n, west: w, east: e },
      osm: { type: r.osm_type, id: r.osm_id },
      kind: r.type,
      isSchool
    };
  });
  // 学校类结果排前面，其余保持 Nominatim 的相关度顺序
  return out.sort((a, b) => Number(b.isSchool) - Number(a.isSchool));
}
