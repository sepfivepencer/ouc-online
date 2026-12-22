// 头顶的真实航班：经共享缓存 Worker 转发 adsb.lol 的数据（ODbL）。没配置 Worker 或拿不到数据时就没有飞机，不编造。
import { CACHE_URL } from '../data/overpass.js';

export const FLIGHTS_EVERY = 180e3;
const DEG = Math.PI / 180,
  EARTH = 6371000;

/** @returns {Promise<Array<{callsign:string, lat:number, lon:number, alt:number, speed:number, track:number, type:string, at:number}>|null>} */
export async function fetchFlights(origin, { fetchFn = fetch, base = CACHE_URL, timeoutMs = 8000 } = {}) {
  if (!base) return null;
  try {
    const res = await fetchFn(
      `${base.replace(/\/$/, '')}/planes?lat=${origin.lat.toFixed(1)}&lon=${origin.lon.toFixed(1)}`,
      { signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { at, planes } = await res.json();
    return planes.map(([callsign, lat, lon, alt, speed, track, type, age]) => ({
      callsign,
      lat,
      lon,
      alt,
      speed,
      track,
      type,
      at: at - age * 1000,
    }));
  } catch (err) {
    console.warn('[航班] 获取失败：', err.message);
    return null;
  }
}

/**
 * ms 时刻飞机在哪：按最后的航向和速度往前推
 * @returns {{x:number, y:number, z:number, distance:number, elevation:number}} 相对校园的位置（米，x 东、y 上、z 南）；elevation 度，已扣掉地球弯曲
 */
export function flightAt(f, ms, origin) {
  const t = (ms - f.at) / 1000,
    k = Math.cos(origin.lat * DEG) * EARTH * DEG;
  const x = (f.lon - origin.lon) * k + Math.sin(f.track * DEG) * f.speed * t,
    z = -(f.lat - origin.lat) * EARTH * DEG - Math.cos(f.track * DEG) * f.speed * t;
  const flat = Math.hypot(x, z),
    y = f.alt - (flat * flat) / (2 * EARTH);
  return { x, y, z, distance: Math.hypot(flat, y), elevation: Math.atan2(y, flat) / DEG };
}

/** 现在看得见的几架，由高到低 */
export const overhead = (flights, ms, origin, limit = 8) =>
  (flights ?? [])
    .map((f) => ({ flight: f, ...flightAt(f, ms, origin) }))
    .filter((p) => p.elevation > 5 && p.distance < 90e3)
    .sort((a, b) => b.elevation - a.elevation)
    .slice(0, limit);

const COMPASS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export function flightText(p) {
  const { callsign, alt, track } = p.flight;
  return `${callsign || '一架飞机'} 正从${compass(Math.atan2(p.x, -p.z) / DEG)}边飞过，高 ${(alt / 1000).toFixed(1)} 公里，往${compass(track)}飞`;
}
