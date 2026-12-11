// 用学校边界（relation/way 的 area，或 bbox）向 Overpass 查询校园要素。
import { createRateLimiter } from './rateLimit.js';
import { defaultHeaders } from './http.js';
import { distanceMeters } from './projection.js';

const ENDPOINT = 'https://overpass-api.de/api/interpreter';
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

/** 执行查询，返回 Overpass 原始 JSON */
export async function fetchOverpass(query, { fetchImpl = fetch, signal } = {}) {
  const res = await limit(() => fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { ...defaultHeaders(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
    signal
  }));
  if (res.status === 429) throw new Error('Overpass 请求过于频繁，请稍后再试');
  if (!res.ok) throw new Error(`Overpass 请求失败：HTTP ${res.status}`);
  return res.json();
}

/**
 * 先按学校边界（area）查询；没有建筑时退回 bbox 查询。
 */
export async function fetchCampusRaw(school, { maxExtent, fetchImpl, signal } = {}) {
  const bounds = resolveBounds(school, maxExtent);
  const areaId = bounds.clamped ? null : areaIdFor(school.osm);
  let raw = null;
  let usedArea = false;
  if (areaId) {
    raw = await fetchOverpass(buildQuery({ areaId, bbox: bounds.bbox }), { fetchImpl, signal });
    usedArea = raw.elements?.some((e) => e.tags?.building) ?? false;
    if (!usedArea) raw = null;
  }
  if (!raw) raw = await fetchOverpass(buildQuery({ bbox: bounds.bbox }), { fetchImpl, signal });
  return { raw, bounds, usedArea };
}
