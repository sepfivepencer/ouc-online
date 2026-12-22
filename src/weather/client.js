// 实时天气：Open-Meteo（免密钥，非商业免费，数据 CC BY 4.0，界面上要注明来源）。
// 同一所学校 15 分钟内只请求一次；失败时返回 null，画面用默认的晴天。

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const FIELDS = [
  'temperature_2m',
  'weather_code',
  'cloud_cover',
  'precipitation',
  'visibility',
  'snow_depth',
  'wind_speed_10m',
  'wind_direction_10m',
];
export const REFRESH_MS = 15 * 60e3;
const cache = new Map();

export function weatherUrl(lat, lon) {
  // 保留两位小数（约 1 公里）足够，天气模型的格点比这粗
  const q = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    current: FIELDS.join(','),
    timezone: 'auto',
  });
  return `${ENDPOINT}?${q}`;
}

/**
 * @param {{lat:number, lon:number}} origin
 * @param {{fetchFn?:typeof fetch, timeoutMs?:number, now?:number}} [opts]
 * @returns {Promise<{current:import('./conditions.js').Current, utcOffset:number, fetchedAt:number}|null>}
 */
export async function fetchWeather(origin, { fetchFn = fetch, timeoutMs = 8000, now = Date.now() } = {}) {
  const url = weatherUrl(origin.lat, origin.lon);
  const hit = cache.get(url);
  if (hit && now - hit.fetchedAt < REFRESH_MS) return hit;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    if (!Number.isFinite(j.current?.weather_code)) throw new Error('返回数据里没有当前天气');
    const out = { current: j.current, utcOffset: (j.utc_offset_seconds ?? 0) / 3600, fetchedAt: now };
    cache.set(url, out);
    return out;
  } catch (err) {
    console.warn('[天气] 获取失败，使用默认天气：', err.message);
    return hit ?? null;
  }
}
