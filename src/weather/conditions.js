// 把天气数据（Open-Meteo 的 current 字段，WMO 天气代码）变成画面参数。纯函数，方便测试。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** WMO 天气代码 -> 中文和图标 */
const CODES = [
  [[0], '晴', '☀️'],
  [[1], '晴间多云', '🌤'],
  [[2], '多云', '⛅'],
  [[3], '阴', '☁️'],
  [[45, 48], '雾', '🌫'],
  [[51, 53, 55], '毛毛雨', '🌦'],
  [[56, 57, 66, 67], '冻雨', '🌧'],
  [[61, 80], '小雨', '🌧'],
  [[63, 81], '中雨', '🌧'],
  [[65, 82], '大雨', '🌧'],
  [[71, 77, 85], '小雪', '🌨'],
  [[73], '中雪', '🌨'],
  [[75, 86], '大雪', '❄️'],
  [[95, 96, 99], '雷雨', '⛈'],
];
export function describeCode(code) {
  const hit = CODES.find(([list]) => list.includes(code));
  return hit ? { label: hit[1], icon: hit[2] } : { label: '未知', icon: '🌡' };
}

const WIND_NAMES = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
/** 蒲福风级（输入 km/h） */
export function beaufort(kmh) {
  const limits = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
  const i = limits.findIndex((l) => kmh < l);
  return i < 0 ? 12 : i;
}
export const windName = (deg) => WIND_NAMES[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/**
 * @typedef {object} Current Open-Meteo current 字段的子集
 * @property {number} weather_code @property {number} cloud_cover 百分比 @property {number} [temperature_2m]
 * @property {number} [precipitation] 毫米 @property {number} [visibility] 米 @property {number} [snow_depth] 米
 * @property {number} [wind_speed_10m] km/h @property {number} [wind_direction_10m] 风的来向（度）
 *
 * @param {Current} c
 * @returns 画面参数：cloud/gloom/rain/snow/wet/snowCover/smog/dust 都是 0-1（smog、dust 由 airQuality.js 填）；fogNear/fogFar 是米；wind 是米/秒（x 东、z 南）
 */
export function toParams(c) {
  const code = c.weather_code ?? 0;
  const cloud = clamp((c.cloud_cover ?? [0, 25, 60, 100][Math.min(3, code)]) / 100, 0, 1);
  const isRain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const isSnow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const heavy =
    {
      51: 0.15,
      53: 0.25,
      55: 0.35,
      56: 0.2,
      57: 0.35,
      61: 0.35,
      63: 0.6,
      65: 1,
      66: 0.4,
      67: 0.8,
      80: 0.4,
      81: 0.7,
      82: 1,
      95: 0.85,
      96: 0.9,
      99: 1,
      71: 0.35,
      73: 0.65,
      75: 1,
      77: 0.3,
      85: 0.45,
      86: 1,
    }[code] ?? 0;
  const fog = code === 45 || code === 48;
  let far = 4500;
  if (Number.isFinite(c.visibility)) far = clamp(c.visibility, 90, 4500);
  if (fog) far = Math.min(far, 320);
  if (isRain) far = Math.min(far, 2600 - heavy * 1700);
  if (isSnow) far = Math.min(far, 1500 - heavy * 1100);
  const speed = (c.wind_speed_10m ?? 6) / 3.6;
  const from = ((c.wind_direction_10m ?? 315) * Math.PI) / 180;
  const depth = c.snow_depth ?? 0;
  return {
    cloud: Math.max(cloud, isRain || isSnow ? 0.85 : 0, fog ? 0.6 : 0),
    gloom: clamp((cloud - 0.55) * 0.9 + heavy * (isRain ? 0.45 : 0.15) + (fog ? 0.15 : 0), 0, 0.85),
    fogNear: far * (fog ? 0.02 : 0.12),
    fogFar: far,
    haze: clamp(1 - far / 2500, 0, 1),
    smog: 0,
    dust: 0,
    rain: isRain ? heavy : 0,
    snow: isSnow ? heavy : 0,
    thunder: code >= 95 ? 1 : 0,
    wet: isRain ? clamp(0.5 + heavy, 0, 1) : clamp((c.precipitation ?? 0) * 0.5, 0, 0.4),
    // 地面积雪：有实测雪深就按雪深，没有就按正在下的雪估计
    snowCover: clamp(Math.max(depth > 0.003 ? 0.25 + depth * 8 : 0, isSnow ? 0.3 + heavy * 0.6 : 0), 0, 1),
    // 气象上的风向是“来向”，换成吹去的方向
    wind: { x: -Math.sin(from) * speed, z: Math.cos(from) * speed },
  };
}

/** 手动预设（离线演示、截图用） */
export const PRESETS = {
  clear: {
    label: '晴',
    icon: '☀️',
    current: { weather_code: 0, cloud_cover: 12, wind_speed_10m: 8, wind_direction_10m: 135 },
  },
  cloudy: {
    label: '多云',
    icon: '⛅',
    current: { weather_code: 2, cloud_cover: 60, wind_speed_10m: 14, wind_direction_10m: 315 },
  },
  fog: {
    label: '雾',
    icon: '🌫',
    current: { weather_code: 45, cloud_cover: 90, visibility: 260, wind_speed_10m: 5, wind_direction_10m: 90 },
  },
  rain: {
    label: '雨',
    icon: '🌧',
    current: { weather_code: 63, cloud_cover: 100, precipitation: 2, wind_speed_10m: 22, wind_direction_10m: 45 },
  },
  storm: {
    label: '雷雨',
    icon: '⛈',
    current: { weather_code: 95, cloud_cover: 100, precipitation: 6, wind_speed_10m: 38, wind_direction_10m: 90 },
  },
  smog: {
    label: '雾霾',
    icon: '😷',
    current: { weather_code: 2, cloud_cover: 35, wind_speed_10m: 4, wind_direction_10m: 200 },
    air: { pm25: 260, pm10: 290, dust: 5, aod: 0.9 },
  },
  dust: {
    label: '沙尘',
    icon: '🟠',
    current: { weather_code: 2, cloud_cover: 30, wind_speed_10m: 36, wind_direction_10m: 310 },
    air: { pm25: 60, pm10: 900, dust: 800, aod: 1.2 },
  },
  snow: {
    label: '雪',
    icon: '🌨',
    current: { weather_code: 73, cloud_cover: 100, snow_depth: 0.08, wind_speed_10m: 10, wind_direction_10m: 340 },
  },
};

/** 一行说明，例如「多云 3°C · 东北风 4 级」 */
export function summary(c) {
  const parts = [
    describeCode(c.weather_code).label +
      (Number.isFinite(c.temperature_2m) ? ` ${Math.round(c.temperature_2m)}°C` : ''),
  ];
  if (Number.isFinite(c.wind_speed_10m)) {
    const b = beaufort(c.wind_speed_10m);
    parts.push(b === 0 ? '无风' : `${windName(c.wind_direction_10m ?? 0)} ${b} 级`);
  }
  return parts.join(' · ');
}
