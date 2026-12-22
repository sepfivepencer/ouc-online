// 太阳位置和季节：按学校的经纬度、日期和当地时间计算（NOAA 简化公式，误差约 0.5°，足够画面用）。

const RAD = Math.PI / 180;

/** 一年中的第几天（1-366），按给定的 UTC 偏移 */
export function dayOfYear(date, utcOffsetHours = 0) {
  const d = new Date(date.getTime() + utcOffsetHours * 3600e3);
  return Math.floor(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3,
  );
}

/** 当地钟表时间（0-24 小时） */
export function localHours(date, utcOffsetHours) {
  const h = date.getTime() / 3600e3 + utcOffsetHours;
  return ((h % 24) + 24) % 24;
}

/**
 * 太阳方向，世界坐标 x 东、y 上、z 南。
 * @param {{lat:number, lon:number, day:number, hours:number, utcOffset:number}} p hours 是当地钟表时间
 * @returns {{x:number, y:number, z:number, elevation:number}} 单位向量；elevation 为弧度
 */
export function sunDirection({ lat, lon, day, hours, utcOffset }) {
  const g = ((2 * Math.PI) / 365) * (day - 1 + (hours - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const solarMinutes = hours * 60 + eqTime + 4 * lon - 60 * utcOffset;
  const ha = (solarMinutes / 4 - 180) * RAD; // 时角：正午 0，下午为正
  const phi = lat * RAD;
  const east = -Math.cos(decl) * Math.sin(ha);
  const north = Math.sin(decl) * Math.cos(phi) - Math.cos(decl) * Math.cos(ha) * Math.sin(phi);
  const up = Math.sin(decl) * Math.sin(phi) + Math.cos(decl) * Math.cos(ha) * Math.cos(phi);
  return { x: east, y: up, z: -north, elevation: Math.asin(Math.max(-1, Math.min(1, up))) };
}

/** 没有天气接口返回的时区时的估计：中国统一 +8，其他按经度 */
export function guessUtcOffset(campus) {
  if (/中国|China/i.test(campus.country || '')) return 8;
  return Math.round(campus.origin.lon / 15);
}

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_NAMES = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
/** 手动选季节时用的代表日期（北半球，一年中的第几天） */
export const SEASON_DAY = { spring: 100, summer: 196, autumn: 312, winter: 15 };

/**
 * 植被状态，由日期连续算出（南半球差半年，热带常绿）。
 * leaf = 普通落叶树叶量，autumn = 变色程度，ginkgo 单独算（黄得更晚更集中），blossom = 花期，dry = 草枯黄程度
 */
export function vegetation(day, lat) {
  if (Math.abs(lat) < 23.5)
    return { season: 'summer', leaf: 1, autumn: 0, ginkgoLeaf: 1, ginkgoGold: 0, blossom: 0, dry: 0 };
  const d = lat < 0 ? (day + 182) % 365 : day;
  const up = (a, b) => {
    const t = Math.min(1, Math.max(0, (d - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return {
    season: d < 60 || d >= 335 ? 'winter' : d < 152 ? 'spring' : d < 258 ? 'summer' : 'autumn',
    leaf: up(80, 112) * (1 - up(310, 334)),
    autumn: up(275, 312),
    ginkgoLeaf: up(85, 115) * (1 - up(322, 336)),
    ginkgoGold: up(285, 306),
    blossom: up(82, 94) * (1 - up(108, 120)),
    dry: Math.max(1 - up(70, 105), up(300, 345)),
  };
}
