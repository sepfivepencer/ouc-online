// 校园里的小物件放在哪：路灯、长椅、垃圾桶、灌木、自行车、荷花、芦苇、花草、礁石。
// 只读世界数据，不改方块；返回 PropField 用的列表。纯函数，同一所学校结果固定。
import { typeName } from './palette.js';
import { hashString, mulberry32 } from './rng.js';
import { alongPolyline } from '../data/polyline.js';
import { rasterMask } from './raster.js';
import { seaDistance } from './coast.js';

/**
 * @param {{campus:object, world:import('./world.js').World, result:object, voxelSize:number, surroundings?:object|null}} p
 * @returns {Array<{type:string, x:number, y:number, z:number, rot:number, scale?:number}>}
 */
export function placeScenery({ campus, world, result, voxelSize: s, surroundings }) {
  const out = [];
  const scene = surroundings?.scene ?? {};
  const rng = mulberry32(hashString(campus.id) ^ 0x5ce1e);
  const taken = new Set();
  const key = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  const ground = (x, z) => typeName(world.get(Math.floor(x), 0, Math.floor(z)));
  // 地面层上方两格都空着，而且没放过别的东西
  const free = (x, z) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    return !world.get(i, 1, j) && !world.get(i, 2, j) && !taken.has(key(x, z));
  };
  const put = (type, x, z, rot = 0, extra) => {
    taken.add(key(x, z));
    out.push({ type, x, y: 1, z, rot, ...extra });
  };

  // 路灯、长椅、垃圾桶
  for (const r of campus.roads) {
    if (r.kind === 'steps') continue;
    const path = r.kind === 'path';
    const side = (r.width / 2 + (path ? 0.9 : 1.2)) / s;
    let k = 1;
    for (const p of alongPolyline(r.points, path ? 24 : 30, 8)) {
      k = -k;
      const x = p.x / s + p.nx * side * k,
        z = p.z / s + p.nz * side * k;
      if (free(x, z) && ['grass', 'paving'].includes(ground(x, z)))
        put(path ? 'lampSmall' : 'lamp', x, z, Math.atan2(-p.nx * k, -p.nz * k));
    }
    if (r.kind === 'service') continue;
    for (const p of alongPolyline(r.points, 46, 19)) {
      const k2 = rng() < 0.5 ? 1 : -1;
      const off = side + 0.6;
      const x = p.x / s + p.nx * off * k2,
        z = p.z / s + p.nz * off * k2;
      if (!free(x, z) || !['grass', 'paving'].includes(ground(x, z))) continue;
      put('bench', x, z, Math.atan2(-p.nx * k2, -p.nz * k2));
      const bx = x + p.dx * 1.6,
        bz = z + p.dz * 1.6;
      if (free(bx, bz) && ground(bx, bz) !== 'road') put('bin', bx, bz);
    }
  }

  // 绿地上的野餐桌
  for (const a of campus.areas) {
    if (a.kind !== 'garden' && a.kind !== 'grass') continue;
    const m = rasterMask([a.polygon, ...(a.holes || [])], s);
    for (let i = 0; i < Math.min(5, m.count / 900); i++) {
      const x = m.x0 + Math.floor(rng() * m.w) + 0.5,
        z = m.z0 + Math.floor(rng() * m.h) + 0.5;
      if ([-1, 0, 1].every((d) => free(x + d, z) && free(x, z + d) && ground(x + d, z) === 'grass'))
        put('picnic', x, z, rng() * 6.28);
    }
  }

  // 楼边：灌木丛；宿舍、教学楼、食堂门口停自行车
  const buildings = [...result.buildings, ...result.landmarks.map((l) => ({ ...l, kind: guessKind(l.name) }))];
  for (const b of buildings) {
    const { x0, z0, x1, z1 } = b.box;
    for (let i = 0; i < Math.min(60, (x1 - x0 + z1 - z0) / 3); i++) {
      const along = rng(),
        sideI = Math.floor(rng() * 4);
      // 从包围盒边上往里走，直到碰到墙，在墙外一格种灌木
      let x = sideI < 2 ? x0 + along * (x1 - x0) : sideI === 2 ? x0 - 2 : x1 + 2.9;
      let z = sideI >= 2 ? z0 + along * (z1 - z0) : sideI === 0 ? z0 - 2 : z1 + 2.9;
      const dx = sideI === 2 ? 1 : sideI === 3 ? -1 : 0,
        dz = sideI === 0 ? 1 : sideI === 1 ? -1 : 0;
      let ok = false;
      for (let n = 0; n < 30; n++) {
        if (world.get(Math.floor(x + dx), 1, Math.floor(z + dz))) {
          ok = true;
          break;
        }
        x += dx;
        z += dz;
      }
      if (ok && free(x, z) && ground(x, z) === 'grass')
        put(rng() < 0.2 ? 'flowerbed' : 'shrub', x, z, rng() * 6.28, { scale: 0.8 + rng() * 0.6 });
    }
    const amount = { dormitory: 16, teaching: 12, canteen: 14, library: 18 }[b.kind] ?? 0;
    if (!amount) continue;
    const count = Math.round(amount * (scene.bikes ?? 0.6) * (0.5 + rng()));
    const bx = x0 + (x1 - x0) * (0.55 + rng() * 0.2),
      zEdge = z1;
    for (let i = 0; i < count; i++) {
      const x = bx + i * 0.62;
      let z = zEdge + 4.5;
      while (z > z0 && !world.get(Math.floor(x), 1, Math.floor(z - 1.6))) z -= 1;
      if (Math.abs(z - zEdge) > 12 || world.get(Math.floor(x), 1, Math.floor(z)) || ground(x, z) === 'water') continue;
      out.push({ type: i % 5 === 0 ? 'bikeShare' : 'bike', x, y: 1, z: z + 0.2, rot: (rng() - 0.5) * 0.25, scale: 1 });
    }
  }

  // 水面：点名的池塘种荷花，其他池塘岸边长芦苇
  for (const a of campus.areas) {
    if (a.kind !== 'water') continue;
    const lotus = scene.lotus?.includes(a.name);
    const m = rasterMask([a.polygon, ...(a.holes || [])], s);
    const at = (i, j) => i >= 0 && j >= 0 && i < m.w && j < m.h && m.mask[j * m.w + i];
    for (let j = 0; j < m.h; j++)
      for (let i = 0; i < m.w; i++) {
        if (!at(i, j)) continue;
        const x = m.x0 + i + 0.5,
          z = m.z0 + j + 0.5;
        if (ground(x, z) !== 'water') continue;
        const shore = !at(i - 1, j) || !at(i + 1, j) || !at(i, j - 1) || !at(i, j + 1);
        // 荷叶成片：用低频的正弦场决定疏密
        const patch = Math.sin(x * 0.13) + Math.sin(z * 0.17 + x * 0.05);
        if (lotus && patch > -0.35 && rng() < 0.5)
          out.push({
            type: rng() < 0.22 ? 'lotus' : 'lotusLeaf',
            x: x + rng() - 0.5,
            y: 1,
            z: z + rng() - 0.5,
            rot: rng() * 6.28,
            scale: 0.7 + rng() * 0.7,
          });
        else if (shore && rng() < 0.4)
          out.push({ type: 'reed', x, y: 0.9, z, rot: rng() * 6.28, scale: 0.7 + rng() * 0.6 });
      }
  }

  // 海边礁石
  const coast = surroundings?.coast;
  if (coast) {
    const b = result.bounds;
    for (const p of alongPolyline(coast.line, 5)) {
      if (p.z < (b.z0 - 300) * s || p.z > (b.z1 + 300) * s || rng() < 0.45) continue;
      const x = p.x + (rng() - 0.6) * 22,
        z = p.z + (rng() - 0.5) * 8;
      const d = seaDistance(coast, x, z);
      if (d > 7) continue;
      out.push({
        type: 'rock',
        x: x / s,
        y: d > 0 ? 0.3 : -1.6,
        z: z / s,
        rot: rng() * 6.28,
        scale: 0.6 + rng() * 1.9,
      });
    }
  }
  return out;
}

/** 按名字猜地标用途：宿舍 / 食堂 / 图书馆 / 体育 / 教学 / 其他 */
export function guessKind(name = '') {
  if (/食堂|餐厅/.test(name)) return 'canteen';
  if (/图书馆|学习综合体/.test(name)) return 'library';
  if (/体育|游泳/.test(name)) return 'sports';
  if (/礼堂|讲堂|音乐厅|新清华学堂|剧场/.test(name)) return 'auditorium';
  if (/美术馆|艺术博物馆|博物馆|展览/.test(name)) return 'museum';
  if (/宿舍|公寓|听海苑|望海苑|号楼$/.test(name)) return 'dormitory';
  if (/办公|工字厅|行政/.test(name)) return 'office';
  if (/天文台|校门|二校门|牌坊/.test(name)) return 'other';
  return 'teaching';
}
