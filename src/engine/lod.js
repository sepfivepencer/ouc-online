// 远处区块的低细节版本：把世界按 2×2×2 降采样（多数票），再用同一个 mesher 生成网格，显示时放大 2 倍。
import { World } from './world.js';

/** @param {World} world @param {number} f 降采样倍数 */
export function downsampleWorld(world, f = 2) {
  const S = world.chunkSize;
  const s2 = S / f;
  const out = new World(s2);
  const counts = new Map();
  for (const c of world.chunks.values()) {
    const top = c.topY();
    const dst = out.chunkAt(c.cx, c.cz, true);
    dst.ensureHeight(Math.ceil(top / f) + 1);
    for (let y = 0; y < top; y += f) {
      for (let z = 0; z < S; z += f) {
        for (let x = 0; x < S; x += f) {
          counts.clear();
          let n = 0,
            best = 0,
            bestN = 0;
          for (let dy = 0; dy < f; dy++)
            for (let dz = 0; dz < f; dz++)
              for (let dx = 0; dx < f; dx++) {
                const v = c.get(x + dx, y + dy, z + dz);
                if (!v) continue;
                n++;
                const k = (counts.get(v) || 0) + 1;
                counts.set(v, k);
                if (k > bestN) {
                  bestN = k;
                  best = v;
                }
              }
          // 地面层（y=0）只要有方块就保留，避免远处地面出现破洞
          if (n >= 2 || (y === 0 && n > 0)) dst.data[((y / f) * s2 + z / f) * s2 + x / f] = best;
        }
      }
    }
  }
  return out;
}

/** 远景合并的边长（区块数） */
export const REGION = 4;

/**
 * 把一片区域里各区块的远景网格并成一个，并记下每个区块占的索引范围。
 * 坐标以区域左上角为原点，单位仍是降采样后的格子。
 * @param {Array<{key:string, cx:number, cz:number, mesh:{opaque:object|null, transparent:object|null}}>} parts
 * @param {number} size 降采样后的区块边长
 */
export function mergeRegion(parts, rx, rz, size) {
  const out = {};
  for (const kind of ['opaque', 'transparent']) {
    const list = parts.filter((p) => p.mesh[kind]);
    if (!list.length) {
      out[kind] = null;
      continue;
    }
    const sum = (k) => list.reduce((n, p) => n + p.mesh[kind][k].length, 0);
    const m = { ranges: [], index: new Uint32Array(sum('index')) };
    for (const k of ['position', 'normal', 'color', 'tile', 'glow']) m[k] = new Float32Array(sum(k));
    let v = 0,
      i = 0;
    for (const p of list) {
      const a = p.mesh[kind],
        n = a.position.length / 3;
      const ox = (p.cx - rx * REGION) * size,
        oz = (p.cz - rz * REGION) * size;
      for (let j = 0; j < n; j++) {
        m.position[(v + j) * 3] = a.position[j * 3] + ox;
        m.position[(v + j) * 3 + 1] = a.position[j * 3 + 1];
        m.position[(v + j) * 3 + 2] = a.position[j * 3 + 2] + oz;
      }
      m.normal.set(a.normal, v * 3);
      m.color.set(a.color, v * 3);
      m.tile.set(a.tile, v);
      m.glow.set(a.glow, v);
      for (let j = 0; j < a.index.length; j++) m.index[i + j] = a.index[j] + v;
      m.ranges.push({ key: p.key, start: i, count: a.index.length });
      v += n;
      i += a.index.length;
    }
    out[kind] = m;
  }
  return out;
}
