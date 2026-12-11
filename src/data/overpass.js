// 用学校边界（relation/way 的 area，或 bbox）向 Overpass 查询校园要素。
import { createRateLimiter } from './rateLimit.js';
import { defaultHeaders } from './http.js';
import { distanceMeters } from './projection.js';
import { abortError, downloadFraction, formatBytes, scaleProgress } from './progress.js';

const limit = createRateLimiter(1000);

/** 默认区域上限：边长超过这个值就以中心裁剪 */
export const DEFAULT_MAX_EXTENT_M = 3000;

/**
 * 计算查询范围；区域太大时以中心裁剪，并返回 clamped=true 让界面提示用户。
 * @param {{lat:number, lon:number, bbox:{south:number,north:number,west:number,east:number}}} school
 */
export function resolveBounds(school, maxExtent = DEFAULT_MAX_EXTENT_M) {
  let { south, north, west, east } = school.bbox;
  const width = distanceMeters({ lat: school.lat, lon: west }, { lat: school.lat, lon: east });
  const height = distanceMeters({ lat: south, lon: school.lon }, { lat: north, lon: school.lon });
  let clamped = false;
  if (!(width > 50 && height > 50)) {
    // 只有一个点或很小：给一个 600 m 的默认范围
    const half = 300;
    ({ south, north, west, east } = boxAround(school, half, half));
  } else if (width > maxExtent || height > maxExtent) {
    clamped = true;
    const hw = Math.min(width, maxExtent) / 2;
    const hh = Math.min(height, maxExtent) / 2;
    ({ south, north, west, east } = boxAround(school, hw, hh));
  }
  return { bbox: { south, north, west, east }, width, height, clamped };
}

function boxAround({ lat, lon }, halfW, halfH) {
  const dLat = halfH / 111320;
  const dLon = halfW / (111320 * Math.cos((lat * Math.PI) / 180));
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
}

/** Overpass 的 area id：way + 2400000000，relation + 3600000000 */
export function areaIdFor(osm) {
  if (osm?.type === 'relation') return 3600000000 + osm.id;
  if (osm?.type === 'way') return 2400000000 + osm.id;
  return null;
}

/**
 * @param {{areaId?:number|null, bbox:{south:number,north:number,west:number,east:number}}} opts
 */
export function buildQuery({ areaId, bbox }) {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  // 用 area 时同时限制在 bbox 内，避免过大的关系把半个城市拉进来
  const f = areaId ? `(area.campus)(${b})` : `(${b})`;
  const head = areaId ? `area(${areaId})->.campus;\n` : '';
  return `[out:json][timeout:90];
${head}(
  way["building"]${f};
  relation["building"]${f};
  way["highway"]${f};
  way["landuse"~"^(grass|meadow|forest|recreation_ground|village_green|flowerbed)$"]${f};
  way["leisure"~"^(park|garden|pitch|track|stadium|playground|sports_centre)$"]${f};
  relation["leisure"~"^(park|garden|pitch|track|stadium)$"]${f};
  way["natural"~"^(water|wood|grassland|scrub|sand|beach)$"]${f};
  relation["natural"~"^(water|wood)$"]${f};
  way["waterway"]${f};
  way["amenity"="parking"]${f};
  way["place"="square"]${f};
  node["natural"="tree"]${f};
);
out geom;`;
}

/** 公共 Overpass 服务：主服务器忙或连不上时依次换镜像 */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];

/**
 * 执行查询，返回 Overpass 原始 JSON。网络错误、429、5xx、返回的不是 JSON 或服务器报运行错误时换下一个服务器。
 * @param {string} query
 * onBytes 在下载过程中收到已下载的字节数。
 * @param {{fetchImpl?:typeof fetch, signal?:AbortSignal, endpoints?:string[], onRetry?:(msg:string)=>void, onBytes?:(n:number)=>void}} [opts]
 */
export async function fetchOverpass(query, { fetchImpl = fetch, signal, endpoints = OVERPASS_ENDPOINTS, onRetry, onBytes } = {}) {
  const errors = [];
  for (const url of endpoints) {
    const host = new URL(url).host;
    try {
      const res = await limit(() => {
        // 排队期间被取消的话就不再发请求
        if (signal?.aborted) throw abortError();
        return fetchImpl(url, {
          method: 'POST',
          headers: { ...defaultHeaders(), 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal
        });
      });
      if (res.status === 429) throw new Error('请求过于频繁');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await readText(res, onBytes);
      let json;
      try { json = JSON.parse(text); } catch { throw new Error('返回的不是 JSON（服务器可能出错）'); }
      if (/runtime error|timed out|out of memory/i.test(json.remark || '')) throw new Error(json.remark);
      return json;
    } catch (e) {
      if (signal?.aborted) throw e;
      errors.push(`${host}：${e.message}`);
      if (url !== endpoints[endpoints.length - 1]) onRetry?.(`${host} 不可用，换下一个服务器…`);
    }
  }
  throw new Error(`Overpass 请求失败：\n${errors.join('\n')}`);
}

/** 读取响应正文；能流式读取时边读边报告字节数 */
async function readText(res, onBytes) {
  if (!onBytes || !res.body?.getReader) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
    onBytes(bytes);
  }
  return text + decoder.decode();
}

/** 只是一个点（或很小的范围）时，在附近找名字对得上的校园边界 */
function needsCampusLookup(school) {
  if (school.osm?.type === 'node') return true;
  const { south, north, west, east } = school.bbox || {};
  return !(north - south > 0.0015 && east - west > 0.0015); // 约 150 m
}

/** 名称的主干：去掉括号里的校区名和「站」「公交站」之类的后缀 */
export function baseName(name) {
  return String(name || '').replace(/[（(].*?[)）]/g, '').replace(/(公交站|地铁站|站|校区|东门|西门|南门|北门|正门)$/u, '').trim();
}

/**
 * 从 Overpass 的 `out tags bb` 结果里挑校园边界：名字包含学校名的优先，其次离得最近的。
 * @returns {{osm:{type:string,id:number}, name:string, bbox:{south:number,north:number,west:number,east:number}, lat:number, lon:number}|null}
 */
export function pickCampusBoundary(elements, school) {
  const want = baseName(school.name);
  const cand = (elements || []).filter((e) => e.bounds && (e.type === 'way' || e.type === 'relation')).map((e) => {
    const b = e.bounds;
    const lat = (b.minlat + b.maxlat) / 2, lon = (b.minlon + b.maxlon) / 2;
    const name = e.tags?.name || '';
    return {
      osm: { type: e.type, id: e.id }, name, lat, lon,
      bbox: { south: b.minlat, north: b.maxlat, west: b.minlon, east: b.maxlon },
      match: want && name.includes(want) ? 1 : 0,
      inside: school.lat >= b.minlat && school.lat <= b.maxlat && school.lon >= b.minlon && school.lon <= b.maxlon ? 1 : 0,
      dist: distanceMeters(school, { lat, lon })
    };
  });
  if (!cand.length) return null;
  cand.sort((a, b) => b.match - a.match || b.inside - a.inside || a.dist - b.dist);
  const best = cand[0];
  return best.match || best.inside ? best : null;
}

/** 选中的是公交站之类的点时，换成附近的校园边界；找不到就原样返回 */
export async function resolveCampus(school, { fetchImpl, signal, onRetry } = {}) {
  if (!needsCampusLookup(school)) return school;
  const q = `[out:json][timeout:25];
wr["amenity"~"^(university|college)$"](around:2000,${school.lat},${school.lon});
out tags bb;`;
  try {
    const raw = await fetchOverpass(q, { fetchImpl, signal, onRetry });
    const hit = pickCampusBoundary(raw.elements, school);
    if (!hit) return school;
    return { ...school, osm: hit.osm, bbox: hit.bbox, lat: hit.lat, lon: hit.lon, boundaryName: hit.name };
  } catch (e) {
    if (signal?.aborted) throw e;
    return school;
  }
}

/**
 * 先确定校园边界（选中的是点时就近找），再按边界（area）查询；没有建筑时退回 bbox 查询。
 * onProgress(text, fraction)：fraction 是 0~1。
 * @param {object} input
 * @param {{maxExtent?:number, fetchImpl?:typeof fetch, signal?:AbortSignal, onProgress?:(text:string, fraction?:number)=>void}} [opts]
 */
export async function fetchCampusRaw(input, { maxExtent, fetchImpl, signal, onProgress } = {}) {
  const say = onProgress || (() => {});
  const lookup = scaleProgress(say, 0, 0.1);
  lookup('正在查找校园边界…', 0);
  const school = await resolveCampus(input, { fetchImpl, signal, onRetry: (m) => lookup(m) });
  const bounds = resolveBounds(school, maxExtent);
  const areaId = bounds.clamped ? null : areaIdFor(school.osm);
  const download = scaleProgress(say, 0.1, 1);
  const query = (q) => {
    download('正在下载校园数据…', 0);
    return fetchOverpass(q, {
      fetchImpl, signal,
      onRetry: (m) => download(m, 0),
      onBytes: (n) => download(`正在下载校园数据… 已下载 ${formatBytes(n)}`, downloadFraction(n))
    });
  };
  let raw = null;
  let usedArea = false;
  if (areaId) {
    raw = await query(buildQuery({ areaId, bbox: bounds.bbox }));
    usedArea = raw.elements?.some((e) => e.tags?.building) ?? false;
    if (!usedArea) raw = null;
  }
  if (!raw) raw = await query(buildQuery({ bbox: bounds.bbox }));
  download('下载完成', 1);
  return { raw, bounds, usedArea, school };
}
