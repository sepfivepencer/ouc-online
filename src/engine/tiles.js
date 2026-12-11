// 材质图集的格子编号：方块类型 × 面（顶/侧/底）。图集本身在 atlas.js 里程序生成。
import { TYPE_OF, TYPE_NAMES } from './palette.js';

/** 每种类型用到的图块名（顶、侧、底） */
export const TYPE_TILES = {
  grass: ['grass_top', 'grass_side', 'soil'],
  paving: ['paving', 'paving', 'paving'],
  road: ['asphalt', 'asphalt', 'asphalt'],
  brick: ['brick_top', 'brick', 'brick_top'],
  stone: ['stone', 'stone', 'stone'],
  wall: ['plaster_top', 'plaster', 'plaster_top'],
  roof_tile: ['roof_tile', 'roof_tile', 'roof_tile'],
  roof_metal: ['roof_metal', 'roof_metal', 'roof_metal'],
  glass: ['glass', 'glass', 'glass'],
  window_lit: ['window', 'window', 'window'],
  wood: ['wood_top', 'wood', 'wood_top'],
  metal: ['metal', 'metal', 'metal'],
  foliage: ['leaves', 'leaves', 'leaves'],
  trunk: ['bark_top', 'bark', 'bark_top'],
  water: ['water', 'water', 'water'],
  lamp: ['lamp', 'lamp', 'lamp'],
  decor: ['decor', 'decor', 'decor']
};

export const TILE_NAMES = [...new Set(Object.values(TYPE_TILES).flat())];
export const ATLAS_COLS = 8;

const TABLE = new Float32Array(256 * 3);
for (let i = 1; i < 256; i++) {
  const t = TYPE_OF[i];
  if (t < 0) continue;
  const names = TYPE_TILES[TYPE_NAMES[t]];
  for (let f = 0; f < 3; f++) TABLE[i * 3 + f] = TILE_NAMES.indexOf(names[f]);
}

/** @param {number} block 调色板编号 @param {0|1|2} face 0 顶 1 侧 2 底 */
export const tileFor = (block, face) => TABLE[block * 3 + face];
