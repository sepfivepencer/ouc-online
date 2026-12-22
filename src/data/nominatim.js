// 按学校名搜索（Nominatim）。规则：每秒最多 1 次请求；只在用户提交时搜索，不做输入即搜。
import { createRateLimiter } from './rateLimit.js';
import { defaultHeaders } from './http.js';

const ENDPOINT = 'https://nominatim.openstreetmap.org';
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
 * @property {boolean} [builtinAlias] 来自内置别名表
 * @property {'exact'|'prefix'} [aliasMatch] 别名表里是精确匹配还是前缀匹配
 */

// Nominatim 对中文校名的匹配不稳定：同一个名字有时只返回公交站，有时什么都没有；
// 有些大学（北京航空航天大学、武汉大学）的名称索引是坏的，按名字（中英文都）搜不到。
// 所以：先查内置别名表（schoolAliases.json，第一次搜索时下载），再按需追加几种查询，合并去重后排序。
const CITY_PREFIXES = [
  '北京',
  '上海',
  '天津',
  '重庆',
  '南京',
  '武汉',
  '西安',
  '成都',
  '广州',
  '杭州',
  '长沙',
  '大连',
  '哈尔滨',
  '兰州',
  '厦门',
  '合肥',
  '济南',
  '青岛',
  '沈阳',
  '长春',
  '深圳',
  '苏州',
  '郑州',
  '昆明',
  '福州',
  '南昌',
  '太原',
  '石家庄',
  '贵阳',
  '南宁',
  '海口',
  '乌鲁木齐',
  '呼和浩特',
  '银川',
  '西宁',
  '拉萨',
  '浙江',
  '江苏',
  '山东',
  '四川',
  '湖南',
  '湖北',
  '吉林',
  '辽宁',
  '黑龙江',
  '河北',
  '河南',
  '山西',
  '陕西',
  '安徽',
  '福建',
  '广东',
  '广西',
  '云南',
  '贵州',
  '甘肃',
  '江西',
  '东北',
  '华东',
  '华南',
  '华中',
  '西北',
  '西南',
];
const CJK = /[㐀-鿿]/;

/** 每次请求的等待时间：先等 15 秒，没响应再等 30 秒重试一次（国内访问 Nominatim 常常很慢） */
export const SEARCH_TIMEOUTS = [15_000, 30_000];

/**
 * 按名称搜索学校。顺序：OSM 编号 → 内置别名 → Nominatim（最多 3 种查询，受 1 次/秒限速）。
 * 内置别名命中时，Nominatim 出错或超时不算失败，直接返回别名结果。
 * @param {string} query
 * @param {{fetchImpl?:typeof fetch, language?:string, onStatus?:(text:string)=>void, timeouts?:number[]}} [opts]
 * @returns {Promise<SchoolCandidate[]>}
 */
export async function searchSchools(
  query,
  { fetchImpl = fetch, language = 'zh-CN,en', onStatus = () => {}, timeouts = SEARCH_TIMEOUTS } = {},
) {
  const q = String(query || '').trim();
  const ref = parseOsmRef(q);
  const run = (path, params) =>
    request(
      path,
      { format: 'jsonv2', addressdetails: '1', 'accept-language': language, ...params },
      { fetchImpl, onStatus, timeouts },
    );
  if (ref) return parseCandidates(await run('lookup', { osm_ids: `${ref.type[0].toUpperCase()}${ref.id}` }));
  if (q.length < 2) return [];

  const local = findAliasCandidates(q, await loadAliases());
  try {
    // 内置别名已经精确命中时，只发一次普通查询（找其他校区），不再追加变体查询
    const remote = await searchNominatim(
      q,
      run,
      local.some((c) => c.aliasMatch === 'exact'),
    );
    return rankCandidates([...local, ...remote], q);
  } catch (e) {
    if (local.length) return local;
    throw e;
  }
}

async function searchNominatim(q, run, haveExact = false) {
  const raw = await run('search', { q, limit: '10' });
  const good = () => haveExact || rankCandidates(parseCandidates(raw), q).some((c) => isCampusMatch(c, q));
  if (CJK.test(q) && !good()) {
    // 结构化查询只看 amenity 名称；去掉「（某某校区）」再搜一次
    const base = baseSchoolName(q);
    raw.push(...(await run('search', { amenity: base, limit: '10' })));
    const city = CITY_PREFIXES.find((c) => base.startsWith(c) && base.length > c.length + 1);
    if (city && !good()) raw.push(...(await run('search', { q: `${base} ${city}`, limit: '10' })));
  }
  return parseCandidates(raw);
}

/** 发一次 Nominatim 请求；超时就用更长的等待时间重试，全部超时才报错 */
async function request(path, params, { fetchImpl, onStatus, timeouts }) {
  const url = `${ENDPOINT}/${path}?${new URLSearchParams(params)}`;
  for (let i = 0; i < timeouts.length; i++) {
    let res;
    try {
      res = await limit(() => fetchImpl(url, { headers: defaultHeaders(), signal: timeoutSignal(timeouts[i]) }));
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      if (timedOut && i < timeouts.length - 1) {
        onStatus(`搜索服务响应较慢，正在重试（最多再等 ${Math.round(timeouts[i + 1] / 1000)} 秒）…`);
        continue;
      }
      if (timedOut)
        throw new SearchError(
          'timeout',
          `搜索服务（Nominatim）${Math.round(timeouts.reduce((a, b) => a + b, 0) / 1000)} 秒内没有响应`,
        );
      throw new SearchError('network', '连不上搜索服务（Nominatim）');
    }
    if (res.status === 429) throw new SearchError('busy', '搜索太频繁了，请等几秒再试');
    if (!res.ok) throw new SearchError('http', `搜索服务（Nominatim）出错：HTTP ${res.status}`);
    return res.json();
  }
  return [];
}

export class SearchError extends Error {
  /** @param {'timeout'|'network'|'busy'|'http'} code */
  constructor(code, message) {
    super(message);
    this.name = 'SearchError';
    this.code = code;
  }
}

/** 没有结果、或搜索失败时给用户看的提示 */
export const SEARCH_HINT =
  '可以试试：英文名（如 Wuhan University）、学校全称、去掉校区名；或者在 openstreetmap.org 找到校园，把链接或编号（如 r10717504）粘贴进来。';

/**
 * 识别用户输入的 OSM 编号：r123、way/123、relation 123、openstreetmap.org 链接
 * @returns {{type:'node'|'way'|'relation', id:number}|null}
 */
export function parseOsmRef(text) {
  const t = String(text || '').trim();
  const m =
    t.match(/(?:^|openstreetmap\.org\/(?:#map=[^/]*\/)?)\b(node|way|relation)[/\s:#]*(\d+)\b/i) ||
    t.match(/^(?:osm[:\s]*)?([nwr])\s*(\d+)$/i);
  if (!m) return null;
  const type = { n: 'node', w: 'way', r: 'relation' }[m[1][0].toLowerCase()];
  return { type, id: Number(m[2]) };
}

/** 去掉括号里的校区名和「XX校区」后缀：北京航空航天大学（学院路校区）→ 北京航空航天大学 */
export function baseSchoolName(name) {
  return (
    String(name)
      .replace(/\s*[（(][^）)]*[）)]\s*$/, '')
      .replace(/(大学|学院)\s*[^\s大学院]{1,6}校区$/, '$1')
      .trim() || String(name).trim()
  );
}

const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[\s·.,'’()（）-]/g, '');

let aliases = null;

/** 内置别名表（37 KB）：第一次搜索时才下载。下载失败就当没有别名表，只靠联网搜索，下次再试 */
export function loadAliases() {
  aliases ??= import('./schoolAliases.js')
    .then((m) => m.default)
    .catch((err) => {
      console.warn('[搜索] 内置别名表加载失败', err);
      aliases = null;
      return [];
    });
  return aliases;
}

/**
 * 在内置别名表里找学校：中文名、简称（北航、武大）、英文名（Beihang University）、英文缩写（BUAA）。
 * 完全相同的排前面；输入至少 2 个字时也匹配前缀（「武汉」不算，前缀至少要 4 个字或包含「大学」）。
 * @param {string} query
 * @param {object[]} table loadAliases() 的结果
 * @returns {SchoolCandidate[]}
 */
export function findAliasCandidates(query, table) {
  const q = norm(query);
  const qBase = norm(baseSchoolName(query));
  if (q.length < 2) return [];
  const hits = [];
  for (const s of table) {
    const keys = [s.name, ...s.aliases].map(norm);
    let rank = -1;
    if (keys.includes(q) || keys.includes(qBase)) rank = 2;
    else if (
      (q.length >= 4 || /大学|学院|university/.test(q)) &&
      keys.some((k) => k.startsWith(q) && k.length - q.length <= 12)
    )
      rank = 1;
    if (rank >= 0) hits.push({ s, rank });
  }
  return hits
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ s, rank }) => ({ ...aliasToCandidate(s), aliasMatch: rank === 2 ? 'exact' : 'prefix' }));
}

function aliasToCandidate(s) {
  return {
    id: `${s.osm.type[0]}${s.osm.id}`,
    name: s.name,
    city: s.city,
    country: '中国',
    displayName: `${s.name}, ${s.city}, 中国`,
    lat: s.lat,
    lon: s.lon,
    bbox: { ...s.bbox },
    osm: { ...s.osm },
    kind: 'university',
    isSchool: true,
    builtinAlias: true,
  };
}

/** 超时信号；老浏览器没有 AbortSignal.timeout 时就不设超时 */
function timeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

const TRANSIT = new Set([
  'bus_stop',
  'station',
  'stop',
  'platform',
  'stop_position',
  'halt',
  'subway_entrance',
  'tram_stop',
]);

/** 是不是「名字对得上的校园边界」 */
function isCampusMatch(c, q) {
  return c.isSchool && c.osm.type !== 'node' && c.name.includes(baseSchoolName(q));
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
    if (c.builtinAlias) s += 2;
    if (TRANSIT.has(c.kind)) s -= 8;
    return s;
  };
  return uniq
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}

/**
 * 只知道编号时找回一所学校（分享链接、换了设备的最近访问）：先查内置别名表，没有再问 Nominatim。
 * @param {string} id 形如 r7469216
 * @param {Parameters<typeof searchSchools>[1]} [opts]
 * @returns {Promise<SchoolCandidate|null>}
 */
export async function lookupSchool(id, opts) {
  const ref = parseOsmRef(id);
  if (!ref) return null;
  const known = (await loadAliases()).find(({ osm }) => osm.type === ref.type && osm.id === ref.id);
  return known ? aliasToCandidate(known) : ((await searchSchools(id, opts))[0] ?? null);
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
      isSchool,
    };
  });
  // 学校类结果排前面，其余保持 Nominatim 的相关度顺序
  return out.sort((a, b) => Number(b.isSchool) - Number(a.isSchool));
}
