// 共享校园数据缓存的逻辑（Cloudflare Worker + KV，免费额度、不需要绑卡）。
// 浏览器只能“按参数要数据”，不能上传：未命中时由 Worker 自己去 Overpass 下载、检查后存进 KV，
// 这样别人没法往缓存里塞假数据，Worker 也不会变成任意查询的开放代理。
// 另外替浏览器转发校园附近的航班（adsb.lol 不允许网页直接读），同一片区域三分钟内只问一次。
// 为了留在免费额度内（每个请求 10 ms CPU）：不解析 JSON，只检查开头和结尾的几百字节。
import { buildQuery, OVERPASS_ENDPOINTS, QUERY_VERSION, snapBbox } from '../src/data/overpass.js';
import { APP_USER_AGENT } from '../src/data/http.js';

/** 缓存保留多久（天）；过期后下次请求会重新下载 */
export const MAX_AGE_DAYS = 60;
/** KV 里最多留多久（天）：比 MAX_AGE_DAYS 长，Overpass 坏掉时还有旧数据可用；到期自动删除，1 GB 空间不会越积越满 */
export const KEEP_DAYS = 120;
/** 和前端的单校区上限一致（3 km），留一点余量 */
const MAX_SPAN_DEG = 0.05;
/** KV 单个值上限 25 MiB；更大的学校不进缓存，前端会自动改为直连 */
const MAX_BYTES = 25 * 1024 * 1024;

/** adsb.lol 不登录时每个出口 IP 每天 500 次：同一格子缓存三分钟，中间的位置由浏览器按航向和速度推算 */
export const PLANES_TTL = 180;
const PLANES_NM = 45;

/** 能用这个 Worker 的网页：线上网站和本地开发。只挡得住别人的网页，脚本可以伪造 Origin，刷量靠限流挡 */
const ALLOWED_ORIGINS = /^(https:\/\/gtaschool\.tech|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** 解析并检查参数：bbox=south,west,north,east（必填，会向外对齐到格子），area=Overpass area id（可选） */
export function parseParams(url) {
  const nums = (url.searchParams.get('bbox') || '').split(',').map(Number);
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)))
    return { error: 'bbox 格式应为 south,west,north,east' };
  const [south, west, north, east] = nums.map((n) => Math.round(n * 1e5) / 1e5);
  if (
    !(south < north && west < east) ||
    north - south > MAX_SPAN_DEG ||
    east - west > MAX_SPAN_DEG ||
    Math.abs(south) > 90 ||
    Math.abs(west) > 180
  ) {
    return { error: 'bbox 超出范围' };
  }
  const areaText = url.searchParams.get('area');
  const areaId = areaText ? Number(areaText) : null;
  if (areaText && !(Number.isInteger(areaId) && areaId > 2400000000)) return { error: 'area 无效' };
  const bbox = snapBbox({ south, west, north, east });
  const key = `osm/v${QUERY_VERSION}/${areaId ?? 'bbox'}/${bbox.south},${bbox.west},${bbox.north},${bbox.east}.json`;
  return { bbox, areaId, key };
}

/** 不解析整个 JSON，只看头尾：是 Overpass 的 JSON、没有运行错误、至少有一个建筑 */
export function looksValid(bytes) {
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return false;
  const dec = new TextDecoder();
  const head = dec.decode(bytes.subarray(0, 400));
  const tail = dec.decode(bytes.subarray(Math.max(0, bytes.byteLength - 600)));
  if (!/^\s*\{/.test(head) || !/"elements"\s*:/.test(head)) return false;
  if (/"remark"\s*:\s*"[^"]*(runtime error|timed out|out of memory|too busy)/i.test(tail)) return false;
  return /"building"/.test(dec.decode(bytes.subarray(0, Math.min(bytes.byteLength, 2_000_000))));
}

async function fromOverpass(query, fetchImpl) {
  const errors = [];
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'User-Agent': APP_USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) {
        errors.push(`${new URL(url).host}: HTTP ${res.status}`);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (looksValid(bytes)) return { bytes };
      errors.push(`${new URL(url).host}: 返回内容无效`);
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e.message}`);
    }
  }
  return { errors };
}

/** 取整到 0.5 度的格子：一片区域的人共用一份缓存，也看不出是谁在看哪所学校 */
export function planesCell(url) {
  const [lat, lon] = ['lat', 'lon'].map((k) =>
    url.searchParams.get(k) ? Math.round(Number(url.searchParams.get(k)) * 2) / 2 : NaN,
  );
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** 附近的航班：[[呼号, 纬度, 经度, 高度（米）, 地速（米/秒）, 航向（度）, 机型, 数据几秒前的]] */
async function planes(url, fetchImpl) {
  const cell = planesCell(url);
  if (!cell) return json(400, { error: 'lat、lon 无效' });
  try {
    const res = await fetchImpl(`https://api.adsb.lol/v2/point/${cell.lat}/${cell.lon}/${PLANES_NM}`, {
      headers: { 'User-Agent': APP_USER_AGENT },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': PLANES_TTL, '400-599': 60 } },
    });
    if (!res.ok) return json(502, { error: `adsb.lol: HTTP ${res.status}` });
    // now 是数据生成的时刻：响应可能来自缓存，浏览器靠它往后推算
    const { ac = [], now } = await res.json();
    const list = ac
      .filter(
        (a) =>
          Number.isFinite(a.lat) &&
          Number.isFinite(a.lon) &&
          Number.isFinite(a.alt_baro) &&
          a.gs > 60 &&
          Number.isFinite(a.track),
      )
      .map((a) => [
        (a.flight || '').trim(),
        a.lat,
        a.lon,
        Math.round(a.alt_baro * 0.3048),
        Math.round(a.gs * 0.5144),
        Math.round(a.track),
        a.t || '',
        Math.round(a.seen_pos ?? 0),
      ]);
    const out = json(200, { at: now ?? Date.now(), planes: list });
    out.headers.set('Cache-Control', 'public, max-age=60');
    return out;
  } catch (e) {
    return json(502, { error: `adsb.lol: ${e.message}` });
  }
}

/** 同一个 IP 短时间内要重新下载的学校太多。已经缓存的学校不走这里，所以共用一个 IP 的校园网不受影响 */
async function tooManyMisses(request, env) {
  if (!env.MISS_LIMITER) return false;
  const { success } = await env.MISS_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
  return !success;
}

/**
 * @param {Request} request
 * @param {{CAMPUS_CACHE: KVNamespace, MISS_LIMITER?: RateLimit}} env
 * @param {typeof fetch} [fetchImpl]
 */
export async function handle(request, env, fetchImpl = fetch) {
  const origin = request.headers.get('Origin');
  if (origin && !ALLOWED_ORIGINS.test(origin)) return json(403, { error: '这个接口只给 gtaschool.tech 使用' });
  const res = await route(request, env, fetchImpl);
  res.headers.set('Vary', 'Origin');
  if (origin) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    res.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.headers.set('Access-Control-Expose-Headers', 'X-Cache, X-Cached-At');
  }
  return res;
}

async function route(request, env, fetchImpl) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'GET') return json(405, { error: '只支持 GET' });
  const url = new URL(request.url);
  if (url.pathname === '/health') return json(200, { ok: true, queryVersion: QUERY_VERSION });
  if (url.pathname === '/planes') return planes(url, fetchImpl);
  if (url.pathname !== '/osm') return json(404, { error: 'not found' });
  const p = parseParams(url);
  if (p.error) return json(400, { error: p.error });

  const found = await env.CAMPUS_CACHE.getWithMetadata(p.key, { type: 'arrayBuffer' });
  const hit = found?.value ? { body: found.value } : null;
  const cachedAt = found?.metadata?.cachedAt;
  const fresh = hit && cachedAt && Date.now() - Date.parse(cachedAt) < MAX_AGE_DAYS * 86400_000;
  if (hit && (fresh || url.searchParams.get('stale') === '1')) {
    return new Response(hit.body, {
      headers: {
        'Content-Type': 'application/json',
        'X-Cache': 'HIT',
        'X-Cached-At': cachedAt || '',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
  const limited = await tooManyMisses(request, env);
  const { bytes, errors } = limited
    ? {}
    : await fromOverpass(buildQuery({ areaId: p.areaId, bbox: p.bbox }), fetchImpl);
  if (!bytes) {
    // 不能下载，但有过期的旧数据：先给旧的
    if (hit)
      return new Response(hit.body, {
        headers: { 'Content-Type': 'application/json', 'X-Cache': 'STALE', 'X-Cached-At': cachedAt || '' },
      });
    if (limited) return json(429, { error: '下载新学校太频繁，请一分钟后再试' });
    return json(502, { error: 'Overpass 暂时不可用', detail: errors });
  }
  const now = new Date().toISOString();
  try {
    await env.CAMPUS_CACHE.put(p.key, bytes, { metadata: { cachedAt: now }, expirationTtl: KEEP_DAYS * 86400 });
  } catch (e) {
    // 例如当天的免费写入次数用完了：数据已经拿到，照常返回，只是这次不缓存
    console.warn('KV 写入失败，这次只返回数据、不缓存：', e);
  }
  return new Response(bytes, {
    headers: { 'Content-Type': 'application/json', 'X-Cache': 'MISS', 'X-Cached-At': now },
  });
}
