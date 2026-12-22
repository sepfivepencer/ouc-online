// Worker 里的总装：把校园变成细腻画风需要的全部网格数据（建筑、地标、地面、树的位置）。
import { hashString } from '../engine/rng.js';
import { typeName, TYPE_OF, COLORS, idx } from '../engine/palette.js';
import { MeshBuilder, TILE_ID, hexRgb } from './builder.js';
import { buildBuilding } from './buildings.js';
import { buildGround, contactShadows } from './ground.js';
import { meshVolume } from './volume.js';
import { cleanRing } from './polygon.js';

const LAMP = [idx('lamp', 0), idx('lamp', 7)];

const TILE = 160; // 建筑按 160 米一块合并，方便视锥剔除

/**
 * @param {any} campus
 * @param {ReturnType<typeof import('../engine/buildWorld.js').buildWorld>} result 带 volumes、trees
 * @param {{surroundings?:object, onProgress?:(f:number)=>void}} [opts]
 */
export function buildSmooth(campus, result, { surroundings, onProgress } = {}) {
  const cfg = result.config,
    s = cfg.voxelSize;
  const seed = hashString(campus.id);
  const placed = new Set(result.buildings.map((b) => b.id));
  const tiles = new Map();
  const ids = {},
    shades = [];
  let n = 0;
  for (const bd of campus.buildings) {
    if (!placed.has(bd.id)) continue;
    const [x, z] = bd.footprint[0];
    const key = `${Math.floor(x / s / TILE)},${Math.floor(z / s / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, new MeshBuilder());
    const b = tiles.get(key);
    b.id = ++n;
    if (buildBuilding(b, bd, cfg, seed)) {
      ids[bd.id] = n;
      if (!bd.minHeight) shades.push({ ring: cleanRing(bd.footprint.map(([px, pz]) => [px / s, pz / s])), y: 1.015 });
    }
  }
  onProgress?.(0.4);
  const buildings = [...tiles.values()].map((b) => b.finish()).filter(Boolean);
  // 被地标盖掉的树不要
  const landmarks = [],
    trees = result.trees.filter((t) => typeName(result.world.get(Math.floor(t.x), 1, Math.floor(t.z))) === 'trunk');
  for (const v of result.volumes) {
    landmarks.push(landmarkMesh(v, trees));
    onProgress?.(0.4 + (0.5 * landmarks.length) / result.volumes.length);
  }
  const ground = buildGround(campus, { s, bounds: result.bounds, coast: surroundings?.coast });
  return { buildings, landmarks, ground, shade: contactShadows(shades), trees, ids };
}

/** 地标在自己的坐标系里做网格，再整体转到位。模型里手工摆的方块树换成和校园一样的树 */
function landmarkMesh({ id, merged, anchor, heading, up, s }, trees) {
  const { W, D, H, voxels } = merged;
  const data = new Uint8Array(W * D * H);
  // vox 的 y 朝北，这里 z 朝南
  for (let y = 0; y < H; y++)
    for (let z = 0; z < D; z++)
      data.set(voxels.subarray((y * D + (D - 1 - z)) * W, (y * D + (D - 1 - z)) * W + W), (y * D + z) * W);
  const at = (x, y, z) => (x < 0 || z < 0 || x >= W || z >= D || y < 0 || y >= H ? 0 : data[(y * D + z) * W + x]);
  const a = (heading * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  const trunks = [];
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      for (let y = 1; y < H; y++)
        if (typeName(at(x, y, z)) === 'trunk') {
          let h = 1;
          while (typeName(at(x, y + h, z)) === 'trunk') h++;
          if (typeName(at(x, y + h, z)) === 'foliage') trunks.push([x, y, z, h]);
          y += h;
        }
  for (const [x, y0, z, h] of trunks) {
    let r = 0,
      crown = 0;
    const reach = h > 1 ? 4 : 1; // 屋顶花园里的小树只清自己这一列附近
    for (let dz = -reach; dz <= reach; dz++)
      for (let dx = -reach; dx <= reach; dx++)
        for (let y = y0; y <= y0 + h + 9; y++) {
          const t = typeName(at(x + dx, y, z + dz));
          if (t !== 'foliage' && !(t === 'trunk' && !dx && !dz)) continue;
          if (t === 'foliage' && h > 1 && y < y0 + 1) continue; // 树下的绿篱留着
          if (t === 'foliage' && !dz) {
            r = Math.max(r, Math.abs(dx));
            crown = Math.max(crown, y - y0);
          }
          data[(y * D + z + dz) * W + x + dx] = 0;
        }
    const lx = x + 0.5 - W / 2,
      lz = z + 0.5 - D / 2;
    const tall = crown - h > 5;
    trees.push({
      x: anchor.x + (lx * cos - lz * sin) / s,
      z: anchor.z + (lx * sin + lz * cos) / s,
      y: y0,
      h,
      r: h > 1 ? Math.max(2, Math.min(3.4, r + 0.5)) : 1.1,
      kind: tall ? 'evergreen' : 'plain',
      seed: (x * 31 + z * 17) % 997,
    });
  }
  despeckle(data, W * D);
  const opaque = new MeshBuilder(),
    clear = new MeshBuilder(),
    ground = new MeshBuilder();
  lampPosts(at, data, W, D, H, opaque);
  meshVolume({ W, H, D, data }, { opaque, clear, ground }, { origin: [-W / 2, 0, -D / 2], groundLayer: true });
  return {
    id,
    x: anchor.x,
    y: up / s,
    z: anchor.z,
    heading,
    scale: 1 / s,
    opaque: opaque.finish(),
    clear: clear.finish(),
    ground: ground.finish(),
  };
}

/**
 * 方块模型里常给墙面随机撒深浅不同的方块来增加质感，平滑以后就成了补丁。
 * 把少数派颜色并到同类型、颜色相近的多数派上，质感改由材质来画。
 */
function despeckle(data, ground) {
  const count = new Uint32Array(256),
    map = new Uint8Array(256);
  for (let i = ground; i < data.length; i++) count[data[i]]++;
  for (let a = 1; a < 256; a++) {
    map[a] = a;
    const type = typeName(a);
    if (!count[a] || !['brick', 'stone', 'wall', 'roof_tile', 'roof_metal', 'paving'].includes(type)) continue;
    let best = a;
    for (let b = 1; b < 256; b++) {
      if (b === a || TYPE_OF[b] !== TYPE_OF[a] || count[b] <= count[best] || count[b] < count[a] * 1.6) continue;
      const d = Math.hypot(
        COLORS[a * 3] - COLORS[b * 3],
        COLORS[a * 3 + 1] - COLORS[b * 3 + 1],
        COLORS[a * 3 + 2] - COLORS[b * 3 + 2],
      );
      if (d < 46) best = b;
    }
    map[a] = best;
  }
  for (let i = ground; i < data.length; i++) if (data[i]) data[i] = map[data[i]] || data[i];
}

/** 地标里“一格金属柱 + 顶上一格灯”的路灯换成细灯杆 */
function lampPosts(at, data, W, D, H, b) {
  const IRON = hexRgb('#3b424b'),
    GLOW = hexRgb('#ffe6b0');
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      for (let y = 3; y < Math.min(H, 9); y++) {
        const v = at(x, y, z);
        if (v < LAMP[0] || v > LAMP[1]) continue;
        let ok = true;
        for (let k = 1; k < y && ok; k++)
          ok = at(x, k, z) !== 0 && !at(x + 1, k, z) && !at(x - 1, k, z) && !at(x, k, z + 1) && !at(x, k, z - 1);
        if (!ok) continue;
        for (let k = 1; k <= y; k++) data[(k * D + z) * W + x] = 0;
        const cx = x + 0.5 - W / 2,
          cz = z + 0.5 - D / 2;
        b.cylinder([cx, 1, cz], 0.2, 0.13, 0.4, IRON, TILE_ID.metal, { sides: 8 });
        b.cylinder([cx, 1.4, cz], 0.07, 0.06, y - 1.4, IRON, TILE_ID.metal, { sides: 8, cap: false });
        b.cylinder([cx, y, cz], 0.18, 0.24, 0.55, GLOW, TILE_ID.lamp, { sides: 8, glow: 1.6 });
        b.cylinder([cx, y + 0.55, cz], 0.32, 0.04, 0.24, IRON, TILE_ID.metal, { sides: 8 });
      }
}
