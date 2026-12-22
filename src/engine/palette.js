// 共享调色板：每个方块就是一个调色板编号（1-255，0 = 空气）。
// 编号所在的分段决定方块类型（材质、是否透明、夜间是否发光），自动生成的建筑和 .vox 地标共用一套。
import paletteJson from '../../data/landmarks/palette.json';

export const PALETTE = paletteJson;

/** 类型 -> 渲染属性 */
export const TYPE_INFO = {
  grass: { solid: true },
  paving: { solid: true },
  road: { solid: true },
  brick: { solid: true },
  stone: { solid: true },
  wall: { solid: true },
  roof_tile: { solid: true },
  roof_metal: { solid: true },
  glass: { solid: true, transparent: true },
  window_lit: { solid: true, emissive: true },
  wood: { solid: true },
  metal: { solid: true },
  foliage: { solid: true },
  trunk: { solid: true },
  water: { solid: false, transparent: true, liquid: true },
  lamp: { solid: true, emissive: true },
  decor: { solid: true },
};
export const TYPE_NAMES = Object.keys(TYPE_INFO);

/** 每个编号的类型下标（TYPE_NAMES 里的位置），0 号为 -1 */
export const TYPE_OF = new Int8Array(256).fill(-1);
/** 每个编号的颜色（线性前的 sRGB 0-255） */
export const COLORS = new Uint8Array(256 * 3);

for (const r of PALETTE.ranges) {
  const t = TYPE_NAMES.indexOf(r.type);
  if (t < 0) throw new Error(`palette.json: 未知类型 ${r.type}`);
  for (let i = r.start; i <= r.end; i++) TYPE_OF[i] = t;
}
for (let i = 1; i < 256; i++) {
  const hex = PALETTE.colors[String(i)] || '#ff00ff';
  const n = parseInt(hex.slice(1), 16);
  COLORS[i * 3] = (n >> 16) & 255;
  COLORS[i * 3 + 1] = (n >> 8) & 255;
  COLORS[i * 3 + 2] = n & 255;
}

export const typeName = (index) => (index > 0 ? TYPE_NAMES[TYPE_OF[index]] : 'air');
export const isSolid = (index) => index > 0 && TYPE_INFO[TYPE_NAMES[TYPE_OF[index]]].solid;
export const isTransparent = (index) => index > 0 && Boolean(TYPE_INFO[TYPE_NAMES[TYPE_OF[index]]].transparent);
export const isEmissive = (index) => index > 0 && Boolean(TYPE_INFO[TYPE_NAMES[TYPE_OF[index]]].emissive);

/** 分段起点，供“某类型第 n 个颜色”用 */
export const RANGE_START = Object.fromEntries(PALETTE.ranges.map((r) => [r.type, r.start]));
export const idx = (type, n = 0) => RANGE_START[type] + n;

/** 在指定类型的分段里找和 '#rrggbb' 最接近的颜色编号（简单的加权 RGB 距离） */
export function nearestColour(hex, types) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  let best = 0,
    bestD = Infinity;
  for (const range of PALETTE.ranges) {
    if (!types.includes(range.type)) continue;
    for (let i = range.start; i <= range.end; i++) {
      const dr = COLORS[i * 3] - r,
        dg = COLORS[i * 3 + 1] - g,
        db = COLORS[i * 3 + 2] - b;
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  return best;
}
