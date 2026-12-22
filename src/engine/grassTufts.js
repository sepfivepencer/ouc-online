// 脚边的草丛和野花：只在角色周围一圈草地上生成，位置由坐标哈希决定，走回来还是同一丛。
import * as THREE from 'three';
import { boxGeometry } from './boxModel.js';
import { idx, typeName } from './palette.js';
import { hash3 } from './rng.js';
import { hexRgb } from '../smooth/builder.js';

const MAX = 5200;
const G = [idx('grass', 1), idx('grass', 3), idx('grass', 5)];
const blades = (h, n, seed) =>
  Array.from({ length: n }, (_, i) => ({
    at: [(hash3(i, seed, 1) - 0.5) * 0.5, 0, (hash3(i, seed, 2) - 0.5) * 0.5],
    size: [0.045, h * (0.6 + hash3(i, seed, 3) * 0.6), 0.045],
    c: G[i % 3],
    tile: 'grass_top',
  }));
const flower = (rgb, seed) => [
  ...blades(0.2, 4, seed),
  ...[0, 1, 2].flatMap((i) => {
    const x = (hash3(i, seed, 5) - 0.5) * 0.5,
      z = (hash3(i, seed, 6) - 0.5) * 0.5,
      h = 0.2 + hash3(i, seed, 7) * 0.14;
    return [
      { at: [x, 0, z], size: [0.03, h, 0.03], c: G[1], tile: 'grass_top' },
      { at: [x, h, z], size: [0.1, 0.07, 0.1], c: rgb },
    ];
  }),
];

/**
 * @param {number} [R] 草丛的半径（米）
 * @param {{all:THREE.BufferGeometry[], flower:(hex:string, seed:number)=>THREE.BufferGeometry}} [shapes] 换用别的草丛模型（细腻画风），顺序同下面的 defs
 */
export function createGrassTufts(parent, material, R = 30, shapes) {
  const defs = [
    blades(0.24, 7, 1),
    blades(0.4, 8, 2),
    flower([0.85, 0.7, 0.08], 3),
    flower([0.78, 0.78, 0.85], 4),
    flower([0.5, 0.16, 0.6], 5),
  ];
  const meshes = defs.map((d, i) => {
    const m = new THREE.InstancedMesh(shapes?.all[i] ?? boxGeometry(d), material, MAX);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.count = 0;
    parent.add(m);
    return m;
  });
  const last = new THREE.Vector2(1e9, 1e9);
  let world = null,
    lastFlowers = null;
  const mat = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    p = new THREE.Vector3(),
    s = new THREE.Vector3();
  return {
    setWorld(w) {
      world = w;
      last.set(1e9, 1e9);
    },
    /** 换成当地这个月开的花：最多三种颜色 @param {string[]} colours */
    setFlowers(colours) {
      if (!colours.length) return;
      for (let i = 0; i < 3; i++) {
        const m = meshes[2 + i],
          hex = colours[i % colours.length];
        m.geometry.dispose();
        m.geometry = shapes ? shapes.flower(hex, 3 + i) : boxGeometry(flower(hexRgb(hex), 3 + i));
      }
    },
    /** flowers：0-1，花的多少（冬天没有）；cover：积雪盖住矮草 */
    update(x, z, { flowers, cover }) {
      if (!world) return;
      for (const m of meshes) m.visible = cover < 0.75;
      if (Math.hypot(x - last.x, z - last.y) < 5 && lastFlowers === flowers) return;
      last.set(x, z);
      lastFlowers = flowers;
      const n = meshes.map(() => 0);
      const cx = Math.floor(x),
        cz = Math.floor(z);
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const d = Math.hypot(i, j);
          if (d > R) continue;
          const wx = cx + i,
            wz = cz + j;
          const h = hash3(wx, 11, wz);
          // 草丛成片分布；外圈逐渐变稀，免得有明显边界
          const patch = Math.sin(wx * 0.21 + Math.sin(wz * 0.13) * 2) + Math.sin(wz * 0.19);
          if (h > (patch > 0.2 ? 0.95 : 0.4) * (1 - Math.max(0, d - R * 0.6) / (R * 0.47))) continue;
          const g = world.get(wx, 0, wz);
          if (typeName(g) !== 'grass' || world.get(wx, 1, wz)) continue;
          if (g === idx('grass', 5) || (g === idx('grass', 3) && h < 0.6)) continue; // 球场草坪保持平整
          const k = hash3(wx, 5, wz);
          const kind = k < flowers * 0.16 ? 2 + Math.floor(hash3(wx, 9, wz) * 3) : patch > 0.9 ? 1 : 0;
          if (n[kind] >= MAX) continue;
          mat.compose(
            p.set(wx + hash3(wx, 1, wz), 1, wz + hash3(wx, 2, wz)),
            q.setFromAxisAngle(up, k * 40),
            s.setScalar(0.7 + h * 0.7),
          );
          meshes[kind].setMatrixAt(n[kind]++, mat);
        }
      meshes.forEach((m, i) => {
        m.count = n[i];
        m.instanceMatrix.needsUpdate = true;
      });
    },
    dispose() {
      for (const m of meshes) {
        parent.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
    },
  };
}
