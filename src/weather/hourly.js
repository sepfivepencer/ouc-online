// Open-Meteo 的逐小时预报（海洋、空气质量）：下载、缓存，按画面里的钟点取值。
// 免密钥、非商业免费，数据 CC BY 4.0。失败时返回 null，画面按没有这项数据处理。

const KEEP_MS = 60 * 60e3;
const cache = new Map();

/**
 * @param {string} endpoint
 * @param {{lat:number, lon:number}} at
 * @param {string[]} fields hourly 字段名
 * @param {{fetchFn?:typeof fetch, timeoutMs?:number, now?:number}} [opts]
 * @returns {Promise<{values:Record<string, number[]>, date:string, utcOffset:number}|null>} 第 0 个值是当地 date 那天的零点
 */
export async function fetchHourly(endpoint, at, fields, { fetchFn = fetch, timeoutMs = 8000, now = Date.now() } = {}) {
  const url = `${endpoint}?${new URLSearchParams({ latitude: at.lat.toFixed(2), longitude: at.lon.toFixed(2), hourly: fields.join(','), forecast_days: 2, timezone: 'auto' })}`;
  const hit = cache.get(url);
  if (hit && now - hit.fetchedAt < KEEP_MS) return hit;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const values = Object.fromEntries(fields.map((k) => [k, j.hourly?.[k] ?? []]));
    if (!values[fields[0]].some(Number.isFinite)) throw new Error('这个位置没有数据');
    const out = {
      values,
      date: j.hourly.time[0].slice(0, 10),
      utcOffset: (j.utc_offset_seconds ?? 0) / 3600,
      fetchedAt: now,
    };
    cache.set(url, out);
    return out;
  } catch (err) {
    console.warn(`[${new URL(endpoint).host}] 获取失败：`, err.message);
    return hit ?? null;
  }
}

/** 某个字段在下标 i（可以是小数）处的值；缺数据返回 null */
export function sample(list, i) {
  const k = Math.min(list.length - 1, Math.max(0, i)),
    a = list[Math.floor(k)],
    b = list[Math.ceil(k)];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.isFinite(a) ? a : Number.isFinite(b) ? b : null;
  return a + (b - a) * (k - Math.floor(k));
}

/** 角度（度）按最短的方向插值 */
export function sampleAngle(list, i) {
  const s = sample(
      list.map((d) => Math.sin((d * Math.PI) / 180)),
      i,
    ),
    c = sample(
      list.map((d) => Math.cos((d * Math.PI) / 180)),
      i,
    );
  return s == null || c == null ? null : ((Math.atan2(s, c) * 180) / Math.PI + 360) % 360;
}

/** 画面里的钟点对应第几个小时：数据是今天零点开始的，页面开过半夜时往后挪一天 */
export function hourIndex(data, hours, now = Date.now()) {
  const today = new Date(now + data.utcOffset * 3600e3).toISOString().slice(0, 10);
  return hours + Math.round((Date.parse(today) - Date.parse(data.date)) / 3600e3);
}
