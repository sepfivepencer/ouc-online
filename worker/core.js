// 共享校园数据缓存的逻辑（Cloudflare Worker + KV，免费额度、不需要绑卡）。
// 浏览器只能“按参数要数据”，不能上传：未命中时由 Worker 自己去 Overpass 下载、检查后存进 KV，
// 这样别人没法往缓存里塞假数据，Worker 也不会变成任意查询的开放代理。
// 为了留在免费额度内（每个请求 10 ms CPU）：不解析 JSON，只检查开头和结尾的几百字节。
import { buildQuery, OVERPASS_ENDPOINTS, QUERY_VERSION } from '../src/data/overpass.js';
import { APP_USER_AGENT } from '../src/data/http.js';

/** 缓存保留多久（天）；过期后下次请求会重新下载 */
export const MAX_AGE_DAYS = 60;
/** 和前端的单校区上限一致（3 km），留一点余量 */
const MAX_SPAN_DEG = 0.05;
/** KV 单个值上限 25 MiB；更大的学校不进缓存，前端会自动改为直连 */
const MAX_BYTES = 25 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Expose-Headers': 'X-Cache, X-Cached-At'
};

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

/** 解析并检查参数：bbox=south,west,north,east（必填），area=Overpass area id（可选） */
export function parseParams(url) {
  const nums = (url.searchParams.get('bbox') || '').split(',').map(Number);
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) return { error: 'bbox 格式应为 south,west,north,east' };
  const [south, west, north, east] = nums.map((n) => Math.round(n * 1e5) / 1e5);
  if (!(south < north && west < east) || north - south > MAX_SPAN_DEG || east - west > MAX_SPAN_DEG || Math.abs(south) > 90 || Math.abs(west) > 180) {
    return { error: 'bbox 超出范围' };
  }
  const areaText = url.searchParams.get('area');
  const areaId = areaText ? Number(areaText) : null;
  if (areaText && !(Number.isInteger(areaId) && areaId > 2400000000)) return { error: 'area 无效' };
  const bbox = { south, west, north, east };
  const key = `osm/v${QUERY_VERSION}/${areaId ?? 'bbox'}/${south},${west},${north},${east}.json`;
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
        body: `data=${encodeURIComponent(query)}`
      });
      if (!res.ok) { errors.push(`${new URL(url).host}: HTTP ${res.status}`); continue; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (looksValid(bytes)) return { bytes };
      errors.push(`${new URL(url).host}: 返回内容无效`);
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e.message}`);
    }
  }
  return { errors };
}

/**
 * @param {Request} request
 * @param {{CAMPUS_CACHE: KVNamespace}} env
 * @param {typeof fetch} [fetchImpl]
 */
export async function handle(request, env, fetchImpl = fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') return json(405, { error: '只支持 GET' });
  const url = new URL(request.url);
  if (url.pathname === '/health') return json(200, { ok: true, queryVersion: QUERY_VERSION });
  if (url.pathname !== '/osm') return json(404, { error: 'not found' });
  const p = parseParams(url);
  if (p.error) return json(400, { error: p.error });

  const found = await env.CAMPUS_CACHE.getWithMetadata(p.key, { type: 'arrayBuffer' });
  const hit = found?.value ? { body: found.value } : null;
  const cachedAt = found?.metadata?.cachedAt;
  const fresh = hit && cachedAt && Date.now() - Date.parse(cachedAt) < MAX_AGE_DAYS * 86400_000;
  if (hit && (fresh || url.searchParams.get('stale') === '1')) {
    return new Response(hit.body, { headers: { ...CORS, 'Content-Type': 'application/json', 'X-Cache': 'HIT', 'X-Cached-At': cachedAt || '', 'Cache-Control': 'public, max-age=3600' } });
  }
  const { bytes, errors } = await fromOverpass(buildQuery({ areaId: p.areaId, bbox: p.bbox }), fetchImpl);
  if (!bytes) {
    // 下载失败但有过期的旧数据：先给旧的
    if (hit) return new Response(hit.body, { headers: { ...CORS, 'Content-Type': 'application/json', 'X-Cache': 'STALE', 'X-Cached-At': cachedAt || '' } });
    return json(502, { error: 'Overpass 暂时不可用', detail: errors });
  }
  const now = new Date().toISOString();
  await env.CAMPUS_CACHE.put(p.key, bytes, { metadata: { cachedAt: now } });
  return new Response(bytes, { headers: { ...CORS, 'Content-Type': 'application/json', 'X-Cache': 'MISS', 'X-Cached-At': now } });
}

