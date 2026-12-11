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
 */

/** @returns {Promise<SchoolCandidate[]>} */
export async function searchSchools(query, { fetchImpl = fetch, language = 'zh-CN,en' } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const url = `${ENDPOINT}?${new URLSearchParams({
    q, format: 'jsonv2', addressdetails: '1', limit: '10', 'accept-language': language
  })}`;
  const res = await limit(() => fetchImpl(url, { headers: defaultHeaders() }));
  if (!res.ok) throw new Error(`Nominatim 请求失败：HTTP ${res.status}`);
  return parseCandidates(await res.json());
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
      isSchool
    };
  });
  // 学校类结果排前面，其余保持 Nominatim 的相关度顺序
  return out.sort((a, b) => Number(b.isSchool) - Number(a.isSchool));
}
