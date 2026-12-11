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
          let n = 0, best = 0, bestN = 0;
          for (let dy = 0; dy < f; dy++) for (let dz = 0; dz < f; dz++) for (let dx = 0; dx < f; dx++) {
            const v = c.get(x + dx, y + dy, z + dz);
            if (!v) continue;
            n++;
            const k = (counts.get(v) || 0) + 1;
            counts.set(v, k);
            if (k > bestN) { bestN = k; best = v; }
          }
          // 地面层（y=0）只要有方块就保留，避免远处地面出现破洞
          if (n >= 2 || (y === 0 && n > 0)) dst.data[((y / f) * s2 + z / f) * s2 + x / f] = best;
        }
      }
    }
  }
  return out;
}
