// 星星、月亮、行星在天上的真实位置。都是低精度公式（误差不到半度），肉眼看不出差别。
// 方向统一用世界坐标：x 东、y 上、z 南。时间用 UTC 毫秒。
const RAD = Math.PI / 180;
const sin = (d) => Math.sin(d * RAD),
  cos = (d) => Math.cos(d * RAD);
const wrap = (d) => ((d % 360) + 360) % 360;

/** 从 J2000.0 起的天数 */
export const daysSinceJ2000 = (ms) => ms / 86400e3 - 10957.5;
/** 格林尼治恒星时（度） */
export const siderealDegrees = (ms) => wrap(280.46061837 + 360.98564736629 * daysSinceJ2000(ms));

/** 赤道坐标的单位向量 */
export const equatorial = (ra, dec) => [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];

/**
 * 赤道坐标 -> 世界坐标的 3×3 矩阵（按行）
 * @param {number} lat @param {number} lon 度
 */
export function skyMatrix(ms, lat, lon) {
  const t = siderealDegrees(ms) + lon,
    s = sin(t),
    c = cos(t),
    sl = sin(lat),
    cl = cos(lat);
  return [
    [-s, c, 0], // 东
    [cl * c, cl * s, sl], // 上
    [sl * c, sl * s, -cl], // 南
  ];
}
export const toWorld = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);

const OBLIQUITY = 23.439;
/** 黄道坐标 -> 赤道坐标单位向量 */
function fromEcliptic(lon, lat) {
  const x = cos(lat) * cos(lon),
    y = cos(lat) * sin(lon),
    z = sin(lat);
  return [x, y * cos(OBLIQUITY) - z * sin(OBLIQUITY), y * sin(OBLIQUITY) + z * cos(OBLIQUITY)];
}
const sunLongitude = (n) => {
  const g = 357.528 + 0.9856003 * n;
  return wrap(280.46 + 0.9856474 * n + 1.915 * sin(g) + 0.02 * sin(2 * g));
};

/** 月亮的黄经、黄纬、视差（Astronomical Almanac 的低精度公式） */
function moonEcliptic(ms) {
  const T = daysSinceJ2000(ms) / 36525;
  const lon =
    218.32 +
    481267.881 * T +
    6.29 * sin(135 + 477198.87 * T) -
    1.27 * sin(259.3 - 413335.36 * T) +
    0.66 * sin(235.7 + 890534.22 * T) +
    0.21 * sin(269.9 + 954397.74 * T) -
    0.19 * sin(357.5 + 35999.05 * T) -
    0.11 * sin(186.5 + 966404.03 * T);
  const lat =
    5.13 * sin(93.3 + 483202.02 * T) +
    0.28 * sin(228.2 + 960400.89 * T) -
    0.28 * sin(318.3 + 6003.15 * T) -
    0.17 * sin(217.6 - 407332.21 * T);
  const parallax =
    0.9508 +
    0.0518 * cos(135 + 477198.87 * T) +
    0.0095 * cos(259.3 - 413335.36 * T) +
    0.0078 * cos(235.7 + 890534.22 * T) +
    0.0028 * cos(269.9 + 954397.74 * T);
  return { lon: wrap(lon), lat, parallax };
}

const PHASES = ['新月', '蛾眉月', '上弦月', '盈凸月', '满月', '亏凸月', '下弦月', '残月'];
const PHASE_ICONS = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];

/**
 * @returns {{dir:number[], lit:number, phase:string, icon:string, age:number}} dir 已经扣掉视差（在地面上看到的方向）；lit 是亮面比例 0-1；age 是离新月的角度
 */
export function moonAt(ms, lat, lon) {
  const m = moonEcliptic(ms),
    age = wrap(m.lon - sunLongitude(daysSinceJ2000(ms)));
  const d = toWorld(skyMatrix(ms, lat, lon), fromEcliptic(m.lon, m.lat));
  d[1] -= sin(m.parallax);
  const l = Math.hypot(...d);
  // 新月、上弦、满月、下弦各占前后约一天，其余时间是中间的月相
  const near = [0, 90, 180, 270].findIndex((a) => Math.abs(wrap(age - a + 180) - 180) < 7);
  const i = near >= 0 ? near * 2 : Math.floor(age / 90) * 2 + 1;
  return {
    dir: d.map((v) => v / l),
    lit: (1 - cos(age) * cos(m.lat)) / 2,
    phase: PHASES[i],
    icon: PHASE_ICONS[i],
    age,
  };
}

// 肉眼行星的轨道根数（J2000，JPL 近似值）：a, e, i, L, ϖ, Ω，以及 L 每天走多少度、星等、颜色
const EARTH = [1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, 0.9856091];
const PLANETS = [
  {
    name: '金星',
    mag: -4.1,
    bv: 0.75,
    el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 1.60213034],
  },
  {
    name: '火星',
    mag: 0.3,
    bv: 1.45,
    el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.52402075],
  },
  {
    name: '木星',
    mag: -2.3,
    bv: 0.8,
    el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, 0.08308529],
  },
  {
    name: '土星',
    mag: 0.6,
    bv: 0.95,
    el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, 0.03344414],
  },
];
function heliocentric([a, e, inc, L, peri, node, rate], n) {
  const M = wrap(L + rate * n - peri) * RAD;
  let E = M;
  for (let i = 0; i < 6; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e),
    y = a * Math.sqrt(1 - e * e) * Math.sin(E),
    w = peri - node;
  const u = x * cos(w) - y * sin(w),
    v = x * sin(w) + y * cos(w);
  return [u * cos(node) - v * sin(node) * cos(inc), u * sin(node) + v * cos(node) * cos(inc), v * sin(inc)];
}
/** 金木水火土里肉眼最亮的四颗，格式和星表一致：赤道坐标单位向量 + 星等 + 色指数 */
export function planetsAt(ms) {
  const n = daysSinceJ2000(ms),
    E = heliocentric(EARTH, n);
  return PLANETS.map(({ name, mag, bv, el }) => {
    const P = heliocentric(el, n),
      d = P.map((v, i) => v - E[i]),
      l = Math.hypot(...d);
    const [x, y, z] = d.map((v) => v / l);
    return { name, mag, bv, v: [x, y * cos(OBLIQUITY) - z * sin(OBLIQUITY), y * sin(OBLIQUITY) + z * cos(OBLIQUITY)] };
  });
}

/** scripts/stars.py 打包的星表 -> 位置（赤道坐标单位向量）、星等、色指数 */
export function decodeStars({ count, data }) {
  const bin = atob(data),
    at = (i) => bin.charCodeAt(i);
  const v = new Float32Array(count * 3),
    mag = new Float32Array(count),
    bv = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    v.set(
      equatorial(((at(o) + at(o + 1) * 256) / 65535) * 360, ((at(o + 2) + at(o + 3) * 256) / 65535) * 180 - 90),
      i * 3,
    );
    mag[i] = at(o + 4) / 25 - 2;
    bv[i] = at(o + 5) / 80 - 0.5;
  }
  return { v, mag, bv };
}
