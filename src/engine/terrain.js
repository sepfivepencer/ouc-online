// 校园外面的地形高度：真实高程 + 校园附近压平。主线程铺地面，Worker 往上面摆房子和马路，两边算出来必须一致。
import { seaDistance } from './coast.js';

export const CELL = 32; // 地形格子（米）
export const HALF = 3840; // 以校园为中心，向外铺多远
export const N = (HALF * 2) / CELL;

const smoothstep = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function decodeHeights(t) {
  if (!t) return () => 0;
  const bin = atob(t.data);
  const n = t.size,
    half = n / 2;
  const at = (i, j) => bin.charCodeAt(Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))) * t.step;
  return (x, z) => {
    // 双线性插值
    const u = x / t.cell + half - 0.5,
      v = z / t.cell + half - 0.5;
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/**
 * @param {{surroundings?:object|null, bounds:{x0:number,x1:number,z0:number,z1:number}, voxelSize:number, smooth:boolean}} p bounds 是方块坐标，其余都是米
 */
export function createTerrain({ surroundings, bounds, voxelSize: s, smooth }) {
  const FLAT_Y = smooth ? 0.97 : 0.45; // 平地比校园地面略低，避免重叠闪烁
  const coast = surroundings?.coast ?? null;
  const rawHeight = decodeHeights(surroundings?.terrain);
  const B = { x0: bounds.x0 * s, x1: (bounds.x1 + 1) * s, z0: bounds.z0 * s, z1: (bounds.z1 + 1) * s };
  const outside = (x, z) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1));
  // 离校园 180 米内压平，再往外逐渐过渡到真实高度
  const landHeight = (x, z) => FLAT_Y + Math.max(0, rawHeight(x, z) - 8) * smoothstep(outside(x, z), 180, 900);

  /** 每格的高度；海里是 -9 */
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = -HALF + (i + 0.5) * CELL,
        z = -HALF + (j + 0.5) * CELL;
      if (coast && seaDistance(coast, x, z) < 30) {
        H[j * N + i] = -9;
        continue;
      }
      const h = landHeight(x, z) - FLAT_Y;
      H[j * N + i] = smooth ? h + FLAT_Y : h < 3 ? FLAT_Y : FLAT_Y + Math.round(h / 4) * 4;
    }

  /** 画出来的地面在这一点有多高（细腻画风按三角面插值，方块画风取格子高度） */
  function groundY(x, z) {
    const u = (x + HALF) / CELL,
      v = (z + HALF) / CELL,
      i = Math.floor(u),
      j = Math.floor(v);
    if (i < 0 || j < 0 || i >= N || j >= N || H[j * N + i] < 0) return FLAT_Y;
    if (!smooth) return H[j * N + i];
    const a = u - i,
      b = v - j,
      at = (p, q) => landHeight(-HALF + p * CELL, -HALF + q * CELL);
    const h00 = at(i, j),
      h11 = at(i + 1, j + 1),
      h10 = at(i + 1, j),
      h01 = at(i, j + 1);
    // 和 outskirts.js 的三角形同一条对角线（左下 - 右上）
    return a + b < 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
  }
  return { FLAT_Y, coast, B, outside, landHeight, H, groundY };
}
