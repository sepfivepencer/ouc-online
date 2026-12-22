// 用学校边界（relation/way 的 area，或 bbox）向 Overpass 查询校园要素。
import { createRateLimiter } from './rateLimit.js';
import { defaultHeaders } from './http.js';
import { distanceMeters } from './projection.js';
import { abortError, downloadFraction, formatBytes, scaleProgress } from './progress.js';

const limit = createRateLimiter(1000);

/** 查询内容的版本：改了 buildQuery 就加 1，共享缓存会按新版本重新下载 */
export const QUERY_VERSION = 2;

/** 共享缓存（Cloudflare Worker）的地址；构建时用 VITE_CACHE_URL 配置，不配就直接连 Overpass */
export const CACHE_URL = import.meta.env?.VITE_CACHE_URL || '';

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

/**
 * 把范围向外对齐到 0.001 度（约 100 米）的格子：边界数据小有出入时，同一所学校在共享缓存里仍是同一份。
 * 只向外扩，不会切掉校园边缘；多下载的部分由 osmToCampus 按原来的范围裁掉。
 * 先换成 1e-5 度的整数再取整，避免 36.123 * 1000 = 36122.999… 这类误差让已经对齐的范围又往外扩一格。
 */
export function snapBbox({ south, west, north, east }) {
  const down = (v) => Math.floor(Math.round(v * 1e5) / 100) / 1000;
  const up = (v) => Math.ceil(Math.round(v * 1e5) / 100) / 1000;
  return { south: down(south), west: down(west), north: up(north), east: up(east) };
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
  way["building:part"]${f};
  relation["building:part"]${f};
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

/**
 * 公共 Overpass 服务，按顺序尝试。
 * overpass-api.de 忙时会立刻返回 502「at capacity」，过几秒重试通常就能排上；
 * kumi / private.coffee 偶尔整台坏掉（返回 200 + HTML 错误页）；maps.mail.ru 作为最后的备用。
 */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** 每轮都失败后，下一轮之前等待的秒数（指数退避，Overpass 官方建议这样重试） */
export const RETRY_DELAYS_S = [5, 15, 30];
/** 单个请求的超时：查询里写了 timeout:90，再留一点下载时间 */
export const REQUEST_TIMEOUT_MS = 150_000;

/** 不需要换服务器重试的错误（比如查询本身写错了） */
class FatalOverpassError extends Error {}

/**
 * 执行查询，返回 Overpass 原始 JSON。
 * 依次尝试每个服务器；网络错误、超时、429、5xx、返回 HTML 错误页或运行错误时换下一个。
 * 一轮全部失败后按 RETRY_DELAYS_S 等待再来一轮，直到用完。
 * @param {string} query
 * @param {{fetchImpl?:typeof fetch, signal?:AbortSignal, endpoints?:string[], rounds?:number, delaysS?:number[],
 *   timeoutMs?:number, onRetry?:(msg:string)=>void, onBytes?:(n:number)=>void, sleep?:(ms:number, signal?:AbortSignal)=>Promise<void>}} [opts]
 *   onBytes 在下载过程中收到已下载的字节数。
 */
export async function fetchOverpass(
  query,
  {
    fetchImpl = fetch,
    signal,
    endpoints = OVERPASS_ENDPOINTS,
    rounds = RETRY_DELAYS_S.length + 1,
    delaysS = RETRY_DELAYS_S,
    timeoutMs = REQUEST_TIMEOUT_MS,
    onRetry,
    onBytes,
    sleep = abortableSleep,
  } = {},
) {
  const lastError = new Map();
  for (let round = 0; round < rounds; round++) {
    if (round > 0) {
      const wait = delaysS[Math.min(round - 1, delaysS.length - 1)] ?? 10;
      for (let left = wait; left > 0; left--) {
        onRetry?.(`地图服务器都很忙，${left} 秒后第 ${round + 1} 次尝试…`);
        await sleep(1000, signal);
      }
    }
    for (const url of endpoints) {
      const host = new URL(url).host;
      try {
        return await requestOnce(url, query, { fetchImpl, signal, timeoutMs, onBytes });
      } catch (e) {
        if (signal?.aborted) throw signal.reason ?? e;
        if (e instanceof FatalOverpassError) throw e;
        lastError.set(host, e.message);
        const isLast = round === rounds - 1 && url === endpoints[endpoints.length - 1];
        if (!isLast) onRetry?.(`${host}：${e.message}，换下一个服务器…`);
      }
    }
  }
  const detail = [...lastError].map(([h, m]) => `${h}：${m}`).join('\n');
  throw new Error(`公共地图服务器（Overpass）暂时都不可用，已重试 ${rounds} 轮。请过几分钟再试。\n${detail}`);
}

async function requestOnce(url, query, { fetchImpl, signal, timeoutMs, onBytes }) {
  // 用户取消和超时合成一个 signal（不依赖较新的 AbortSignal.any）
  const ctrl = new AbortController();
  let timedOut = false;
  let timer;
  const onAbort = () => ctrl.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await limit(() => {
      // 排队期间被取消的话就不再发请求
      if (signal?.aborted) throw abortError();
      // 从真正发出请求开始计时（排队等限速的时间不算）
      timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, timeoutMs);
      return fetchImpl(url, {
        method: 'POST',
        headers: { ...defaultHeaders(), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: ctrl.signal,
      });
    });
    const text = await readText(res, res.ok ? onBytes : null);
    if (res.status === 400) throw new FatalOverpassError(`查询有误：${overpassErrorText(text) || 'HTTP 400'}`);
    if (!res.ok) throw new Error(describeStatus(res.status, text));
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(overpassErrorText(text) ? `服务器出错（${overpassErrorText(text)}）` : '返回的不是 JSON');
    }
    if (/runtime error|timed out|out of memory|too busy/i.test(json.remark || ''))
      throw new Error(`服务器出错（${shorten(json.remark)}）`);
    return json;
  } catch (e) {
    if (signal?.aborted) throw signal.reason ?? abortError();
    if (timedOut) throw new Error(`${Math.round(timeoutMs / 1000)} 秒内没有响应`, { cause: e });
    if (e instanceof TypeError) throw new Error('连不上（网络不通或被拦截）', { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function describeStatus(status, text) {
  if (status === 429) return '请求过于频繁（HTTP 429）';
  if (/at capacity|request queue is full|too busy/i.test(text)) return `服务器满载（HTTP ${status}）`;
  if (status >= 500) return `服务器繁忙或出错（HTTP ${status}）`;
  return `HTTP ${status}`;
}

/** 从 Overpass 的 HTML 错误页里取出错误文字 */
export function overpassErrorText(text) {
  const m = /<strong[^>]*>\s*Error\s*<\/strong>\s*:?\s*([^<]+)/i.exec(String(text || ''));
  return m ? shorten(m[1]) : '';
}

const shorten = (s) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
};

/** 可被取消的等待 */
export function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason ?? abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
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
  return String(name || '')
    .replace(/[（(].*?[)）]/g, '')
    .replace(/(公交站|地铁站|站|校区|东门|西门|南门|北门|正门)$/u, '')
    .trim();
}

/**
 * 从 Overpass 的 `out tags bb` 结果里挑校园边界：名字包含学校名的优先，其次离得最近的。
 * @returns {{osm:{type:string,id:number}, name:string, bbox:{south:number,north:number,west:number,east:number}, lat:number, lon:number}|null}
 */
export function pickCampusBoundary(elements, school) {
  const want = baseName(school.name);
  const cand = (elements || [])
    .filter((e) => e.bounds && (e.type === 'way' || e.type === 'relation'))
    .map((e) => {
      const b = e.bounds;
      const lat = (b.minlat + b.maxlat) / 2,
        lon = (b.minlon + b.maxlon) / 2;
      const name = e.tags?.name || '';
      return {
        osm: { type: e.type, id: e.id },
        name,
        lat,
        lon,
        bbox: { south: b.minlat, north: b.maxlat, west: b.minlon, east: b.maxlon },
        match: want && name.includes(want) ? 1 : 0,
        inside:
          school.lat >= b.minlat && school.lat <= b.maxlat && school.lon >= b.minlon && school.lon <= b.maxlon ? 1 : 0,
        dist: distanceMeters(school, { lat, lon }),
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
    // 只是找边界，失败了可以退回原来的点，所以少重试几轮
    const raw = await fetchOverpass(q, { fetchImpl, signal, onRetry, rounds: 2 });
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
export async function fetchCampusRaw(input, { maxExtent, fetchImpl, signal, onProgress, cacheUrl = CACHE_URL } = {}) {
  const say = onProgress || (() => {});
  const lookup = scaleProgress(say, 0, 0.1);
  lookup('正在查找校园边界…', 0);
  const school = await resolveCampus(input, { fetchImpl, signal, onRetry: (m) => lookup(m) });
  const bounds = resolveBounds(school, maxExtent);
  const areaId = bounds.clamped ? null : areaIdFor(school.osm);
  const download = scaleProgress(say, 0.1, 1);
  const direct = (q) => {
    download('正在下载校园数据…', 0);
    return fetchOverpass(q, {
      fetchImpl,
      signal,
      onRetry: (m) => download(m, 0),
      onBytes: (n) => download(`正在下载校园数据… 已下载 ${formatBytes(n)}`, downloadFraction(n)),
    });
  };
  // 先问共享缓存，失败了再直连 Overpass
  const query = async (params) => {
    if (cacheUrl) {
      try {
        download('正在从共享缓存读取…', 0);
        return await fetchFromCache(cacheUrl, params, {
          fetchImpl,
          signal,
          onBytes: (n) => download(`正在从共享缓存读取… 已下载 ${formatBytes(n)}`, downloadFraction(n)),
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        download(`共享缓存不可用（${e.message}），改为直接下载…`, 0);
      }
    }
    return direct(buildQuery(params));
  };
  let raw = null;
  let usedArea = false;
  if (areaId) {
    raw = await query({ areaId, bbox: bounds.bbox });
    usedArea = raw.elements?.some((e) => e.tags?.building) ?? false;
    if (!usedArea) raw = null;
  }
  if (!raw) raw = await query({ bbox: bounds.bbox });
  download('下载完成', 1);
  return { raw, bounds, usedArea, school };
}

/**
 * 从共享缓存 Worker 取原始数据。命中时约 1 秒；未命中时 Worker 会替你去 Overpass 下载并存起来。
 * @param {string} base Worker 地址
 * @param {{areaId?:number|null, bbox:{south:number,north:number,west:number,east:number}}} params
 */
export async function fetchFromCache(
  base,
  { areaId, bbox },
  { fetchImpl = fetch, signal, onBytes, timeoutMs = REQUEST_TIMEOUT_MS } = {},
) {
  const url = new URL('/osm', base);
  const cell = snapBbox(bbox);
  url.searchParams.set('bbox', [cell.south, cell.west, cell.north, cell.east].map((n) => n.toFixed(3)).join(','));
  if (areaId) url.searchParams.set('area', String(areaId));
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url.toString(), { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = JSON.parse(await readText(res, onBytes));
    if (!Array.isArray(json.elements)) throw new Error('返回内容无效');
    return json;
  } catch (e) {
    if (signal?.aborted) throw signal.reason ?? abortError();
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
