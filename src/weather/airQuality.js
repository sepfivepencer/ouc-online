// 空气质量：Open-Meteo Air Quality（CAMS，格点约 45 公里）。PM2.5 让远处发灰发黄，沙尘让天色变橙黄。
import { fetchHourly, sample, hourIndex } from './hourly.js';

const ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const FIELDS = ['pm2_5', 'pm10', 'dust', 'aerosol_optical_depth'];

export const fetchAir = (at, opts) => fetchHourly(ENDPOINT, at, FIELDS, opts);

/** @returns {{pm25:number, pm10:number, dust:number, aod:number}|null} 微克/立方米；aod 是气溶胶光学厚度 */
export function airAt(data, hours, now) {
  if (!data) return null;
  const i = hourIndex(data, hours, now),
    v = data.values;
  return {
    pm25: sample(v.pm2_5, i) ?? 0,
    pm10: sample(v.pm10, i) ?? 0,
    dust: sample(v.dust, i) ?? 0,
    aod: sample(v.aerosol_optical_depth, i) ?? 0.1,
  };
}

/** 国标 HJ 633 的 PM2.5 分级（按小时浓度近似，不是官方 AQI） */
const LEVELS = [
  [35, '优'],
  [75, '良'],
  [115, '轻度污染'],
  [150, '中度污染'],
  [250, '重度污染'],
  [Infinity, '严重污染'],
];
export const airLevel = (pm25) => LEVELS.find(([max]) => pm25 <= max)[1];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * 把空气质量叠到天气参数上。能见度按 Koschmieder 公式估：消光系数约 5 平方米/克（含吸湿），沙尘颗粒大，消光弱一些。
 * @param {ReturnType<typeof import('./conditions.js').toParams>} params
 */
export function withAir(params, air) {
  if (!air) return params;
  const fine = Math.max(0, air.pm25),
    dust = Math.max(0, air.dust);
  const sight = 3.9 / ((fine * 5 + dust * 0.8) * 1e-6 + 1e-4); // 米
  // 画面最远只有四五公里：把几十公里内的能见度变化压缩进来，轻度污染也看得出远山变淡
  const far = Math.min(params.fogFar, clamp(sight * 0.32, 450, 4500));
  const smog = clamp((fine - 25) / 225, 0, 1),
    sand = clamp((dust - 60) / 600, 0, 1);
  return {
    ...params,
    smog,
    dust: sand,
    fogFar: far,
    fogNear: Math.min(params.fogNear, far * 0.12),
    haze: clamp(Math.max(params.haze, 1 - far / 4200, smog * 0.9, sand * 0.88, clamp(air.aod - 0.2, 0, 1) * 0.3), 0, 1),
  };
}

/** 「PM2.5 54（良）」，有沙尘时加上沙尘浓度 */
export function airText(air) {
  if (!air) return null;
  const sand = air.dust > 100 ? ` · 沙尘 ${Math.round(air.dust)}` : '';
  return `PM2.5 ${Math.round(air.pm25)}（${airLevel(air.pm25)}）${sand}`;
}
