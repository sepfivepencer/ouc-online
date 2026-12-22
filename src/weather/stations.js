// 空间站过境：中国空间站和国际空间站的轨道根数来自 CelesTrak，用 SGP4 算它们在天上的位置。
// 肉眼看得见的条件：在地平线上、自己还照得到太阳、地面天已经黑了。
import { json2satrec, propagate, gstime, eciToEcf, ecfToLookAngles, sunPos, jday } from 'satellite.js';
import { sunDirection, dayOfYear } from './solar.js';

export const STATIONS = [
  { id: 48274, name: '中国空间站' },
  { id: 25544, name: '国际空间站' },
];
const RAD = Math.PI / 180;
const KEEP_MS = 6 * 3600e3; // CelesTrak 要求不要频繁下载，轨道根数半天内变化很小
const url = (id) => `https://celestrak.org/NORAD/elements/gp.php?CATNR=${id}&FORMAT=json`;

/** 轨道根数存在 localStorage，过期才重新下载；下载失败就用旧的（几天内误差只有几秒到几十秒） */
export async function fetchStations({
  fetchFn = fetch,
  storage = globalThis.localStorage,
  now = Date.now(),
  timeoutMs = 8000,
} = {}) {
  const out = [];
  await Promise.all(
    STATIONS.map(async ({ id, name }) => {
      const key = `orbit-${id}`;
      let saved = null;
      try {
        saved = JSON.parse(storage?.getItem(key) ?? 'null');
      } catch {
        /* 坏数据当作没有 */
      }
      if (!saved || now - saved.at > KEEP_MS) {
        try {
          const res = await fetchFn(url(id), { signal: AbortSignal.timeout(timeoutMs) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const [elements] = await res.json();
          saved = { at: now, elements };
          storage?.setItem(key, JSON.stringify(saved));
        } catch (err) {
          console.warn(`[空间站] ${name}轨道获取失败：`, err.message);
        }
      }
      if (saved?.elements) out.push({ id, name, satrec: json2satrec(saved.elements) });
    }),
  );
  return out.sort((a, b) => STATIONS.findIndex((s) => s.id === a.id) - STATIONS.findIndex((s) => s.id === b.id));
}

/** 卫星有多少被太阳照着 0-1：地球的影子当成圆柱，边上有太阳视半径造成的一圈半影。sun 是方向（任意长度），p 是公里 */
function sunlit(sun, p) {
  const l = Math.hypot(...sun),
    along = (p.x * sun[0] + p.y * sun[1] + p.z * sun[2]) / l;
  if (along >= 0) return 1;
  const off = Math.sqrt(Math.max(0, p.x ** 2 + p.y ** 2 + p.z ** 2 - along ** 2)),
    blur = -along * 0.00465;
  return Math.min(1, Math.max(0, (off - 6378 + blur) / (2 * blur)));
}

/**
 * @param {{satrec:object}} station @param {number} ms UTC @param {{lat:number, lon:number}} at
 * @returns {{dir:number[], elevation:number, azimuth:number, distance:number, sunlit:number}|null} 角度是度，距离是公里；dir 世界坐标
 */
export function lookAt(station, ms, at) {
  const date = new Date(ms),
    p = propagate(station.satrec, date)?.position;
  if (!p) return null;
  const a = ecfToLookAngles(
    { latitude: at.lat * RAD, longitude: at.lon * RAD, height: 0.03 },
    eciToEcf(p, gstime(date)),
  );
  const c = Math.cos(a.elevation);
  const sun = sunPos(jday(date)).rsun;
  return {
    dir: [c * Math.sin(a.azimuth), Math.sin(a.elevation), -c * Math.cos(a.azimuth)],
    elevation: a.elevation / RAD,
    azimuth: (((a.azimuth / RAD) % 360) + 360) % 360,
    distance: a.rangeSat,
    sunlit: sunlit(sun, p),
  };
}

/** 肉眼看到的亮度 0-1：离得近、被太阳照着、天黑才亮 */
export function brightness(look, sunUp) {
  if (!look || look.elevation < 3 || sunUp > -0.07) return 0;
  const dark = Math.min(1, (-0.07 - sunUp) / 0.06);
  return look.sunlit * dark * Math.min(1, 520 / look.distance) * Math.min(1, look.elevation / 12);
}

const sunUpAt = (ms, at) => {
  const d = new Date(ms);
  return sunDirection({ ...at, utcOffset: 0, day: dayOfYear(d), hours: (ms / 3600e3) % 24 }).y;
};

/** 接下来 hours 小时里第一次肉眼可见、最高超过 15° 的过境 */
export function nextPass(stations, ms, at, hours = 36) {
  let best = null;
  for (const s of stations) {
    for (let t = ms; t < ms + hours * 3600e3 && !(best && t > best.start); t += 30e3) {
      const look = lookAt(s, t, at);
      if (!look) break;
      if (look.elevation < 8) {
        t += look.distance > 4000 ? 90e3 : 0;
        continue;
      }
      if (brightness(look, sunUpAt(t, at)) < 0.15) continue;
      const pass = { name: s.name, start: t, from: look.azimuth, top: look.elevation, end: t };
      for (let u = t; u < t + 720e3; u += 10e3) {
        const l = lookAt(s, u, at);
        if (!l || l.elevation < 8 || brightness(l, sunUpAt(u, at)) < 0.08) break;
        pass.top = Math.max(pass.top, l.elevation);
        pass.end = u;
      }
      if (pass.top < 15) {
        t = pass.end + 60e3;
        continue;
      }
      if (!best || pass.start < best.start) best = pass;
      break;
    }
  }
  return best;
}
