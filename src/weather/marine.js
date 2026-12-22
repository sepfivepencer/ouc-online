// 潮位、海浪、水温：Open-Meteo Marine。格点约 8 公里，近岸的潮位是近似值，不能用来判断能不能下海。
import { fetchHourly, sample, sampleAngle, hourIndex } from './hourly.js';

const ENDPOINT = 'https://marine-api.open-meteo.com/v1/marine';
const FIELDS = ['sea_level_height_msl', 'wave_height', 'wave_direction', 'wave_period', 'sea_surface_temperature'];

export const fetchMarine = (at, opts) => fetchHourly(ENDPOINT, at, FIELDS, opts);

/** 没有数据时：平均潮位、微浪 */
export const CALM = { tide: 0, wave: 0.3, period: 4, from: 135, temperature: null, live: false };

/**
 * @param {Awaited<ReturnType<typeof fetchMarine>>} data
 * @param {number} hours 画面里的当地钟点
 * @returns {{tide:number, wave:number, period:number, from:number, temperature:number|null, live:boolean}} tide 相对平均海平面（米）；from 是浪的来向（度）
 */
export function marineAt(data, hours, now) {
  if (!data) return CALM;
  const i = hourIndex(data, hours, now),
    v = data.values;
  return {
    tide: sample(v.sea_level_height_msl, i) ?? CALM.tide,
    wave: sample(v.wave_height, i) ?? CALM.wave,
    period: sample(v.wave_period, i) ?? CALM.period,
    from: sampleAngle(v.wave_direction, i) ?? CALM.from,
    temperature: sample(v.sea_surface_temperature, i),
    live: true,
  };
}

/** 接下来最近的一次满潮或干潮 @returns {{high:boolean, hour:number, tide:number}|null} hour 可能大于 24（明天） */
export function nextTide(data, hours, now) {
  if (!data) return null;
  const list = data.values.sea_level_height_msl,
    i0 = hourIndex(data, hours, now),
    shift = hours - i0;
  for (let k = Math.max(1, Math.ceil(i0)); k < list.length - 1; k++) {
    const [a, b, c] = [list[k - 1], list[k], list[k + 1]];
    if (![a, b, c].every(Number.isFinite)) continue;
    const high = b >= a && b > c,
      low = b <= a && b < c;
    if (!high && !low) continue;
    // 三个点拟合抛物线，得到比整点更准的时刻
    const d = (a - c) / (2 * (a - 2 * b + c)),
      at = k + d;
    if (at < i0) continue;
    return { high, hour: at + shift, tide: b - ((a - c) * d) / 4 };
  }
  return null;
}

export const clockText = (h) => {
  const m = Math.round((((h % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** 面板上的一行，例如「浪高 0.4 米 · 正在涨潮，15:20 满潮 · 海水 8°C」 */
export function marineText(data, hours, now) {
  if (!data) return null;
  const m = marineAt(data, hours, now),
    next = nextTide(data, hours, now);
  const parts = [`浪高 ${m.wave.toFixed(1)} 米`];
  if (next)
    parts.push(
      `正在${next.high ? '涨' : '退'}潮，${next.hour >= 24 ? '明天 ' : ''}${clockText(next.hour)} ${next.high ? '满潮' : '干潮'}`,
    );
  if (m.temperature != null) parts.push(`海水 ${Math.round(m.temperature)}°C`);
  return parts.join(' · ');
}
