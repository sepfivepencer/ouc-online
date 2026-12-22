// 细腻画风的小物件：圆的灯杆、真正的车轮、叶团状的灌木、尖头草叶。名称和摆放规则与方块画风相同，只换模型。
import * as THREE from 'three';
import { MeshBuilder, TILE_ID, hexRgb } from './builder.js';
import { smoothGeometry } from './geometry.js';

const H = hexRgb;
const IRON = H('#3b424b'),
  STEEL = H('#b9c0c6'),
  WOOD = H('#b07a4a'),
  TYRE = H('#2b2e33'),
  GLOW = H('#ffe6b0'),
  LEAF = [H('#4f9a3a'), H('#6bb544'), H('#3f8636')],
  SOIL = H('#7a5236'),
  STEM = H('#5c9a3c');
const T = TILE_ID;

/** 凹凸的圆团：灌木、石头 */
function lump(b, c, r, rgb, tile, { squash = 1, bumpy = 0.12, detail = 1, flat = false, seed = 0 } = {}) {
  const g = new THREE.IcosahedronGeometry(1, detail),
    p = g.attributes.position;
  const at = (i) => {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    const k =
      1 +
      bumpy * (Math.sin(v[0] * 4.1 + seed) * Math.sin(v[1] * 5.3 + seed * 2) + Math.sin(v[2] * 6.7 + v[0] * 3 + seed));
    return { n: v, q: [c[0] + v[0] * r * k, c[1] + v[1] * r * k * squash, c[2] + v[2] * r * k] };
  };
  for (let i = 0; i < p.count; i += 3) {
    const V = [at(i), at(i + 1), at(i + 2)];
    b.tri(...V.map((v) => v.q), rgb, tile, flat ? {} : { normals: V.map((v) => v.n) });
  }
  g.dispose();
}
/** 平滑的椭球：动物和人的身体 */
export function ellipsoid(b, at, r, rgb, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const V = [i, i + 1, i + 2].map((k) => [p.getX(k), p.getY(k), p.getZ(k)]);
    b.tri(...V.map((v) => v.map((q, a) => at[a] + q * r[a])), rgb, T.plaster, {
      normals: V.map((v) => {
        const n = v.map((q, a) => q / r[a]),
          l = Math.hypot(...n);
        return n.map((q) => q / l);
      }),
    });
  }
  g.dispose();
}
function wheel(b, z, r) {
  const n = 14,
    w = 0.028;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28319,
      c = ((k + 1) / n) * 6.28319;
    const P = (t, rr, x) => [x, r + Math.cos(t) * rr, z + Math.sin(t) * rr];
    b.quad(P(a, r, w), P(c, r, w), P(c, r, -w), P(a, r, -w), TYRE, T.plaster);
    b.quad(P(c, r - 0.05, w), P(a, r - 0.05, w), P(a, r - 0.05, -w), P(c, r - 0.05, -w), TYRE, T.plaster);
    for (const s of [1, -1]) {
      const q = [P(a, r - 0.05, w * s), P(c, r - 0.05, w * s), P(c, r, w * s), P(a, r, w * s)];
      b.quad(...(s > 0 ? [q[1], q[0], q[3], q[2]] : q), TYRE, T.plaster);
    }
  }
  for (let k = 0; k < 4; k++)
    rod(
      b,
      [0, r + Math.cos(k * 0.785) * r * 0.9, z + Math.sin(k * 0.785) * r * 0.9],
      [0, r - Math.cos(k * 0.785) * r * 0.9, z - Math.sin(k * 0.785) * r * 0.9],
      0.008,
      STEEL,
      3,
    );
}
/** 任意两点之间的圆杆 */
export function rod(b, p, q, r, rgb, sides = 5) {
  const A = new THREE.Vector3(...p),
    B = new THREE.Vector3(...q),
    d = B.clone().sub(A).normalize();
  const u = new THREE.Vector3(0, 1, 0).cross(d);
  if (u.lengthSq() < 0.01) u.set(1, 0, 0);
  u.normalize();
  const v = d.clone().cross(u);
  for (let k = 0; k < sides; k++) {
    const N = (t) => u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
    const n0 = N((k / sides) * 6.28319),
      n1 = N(((k + 1) / sides) * 6.28319);
    const at = (o, n) => o.clone().addScaledVector(n, r).toArray();
    b.quad(at(A, n0), at(A, n1), at(B, n1), at(B, n0), rgb, T.metal, {
      normals: [n0, n1, n1, n0].map((x) => x.toArray()),
    });
  }
}
function bike(b, frame) {
  wheel(b, -0.53, 0.34);
  wheel(b, 0.53, 0.34);
  const S = [0, 0.36, -0.05],
    seat = [0, 0.82, -0.2],
    head = [0, 0.84, 0.38],
    rear = [0, 0.34, -0.53],
    front = [0, 0.34, 0.53];
  for (const [p, q] of [
    [S, seat],
    [S, head],
    [seat, head],
    [rear, S],
    [rear, seat],
  ])
    rod(b, p, q, 0.024, frame);
  rod(b, front, [0, 1.0, 0.34], 0.022, STEEL);
  rod(b, [-0.27, 1.02, 0.3], [0.27, 1.02, 0.3], 0.018, IRON);
  b.box([0, 0.84, -0.22], [0.15, 0.07, 0.27], IRON, T.plaster);
  b.box([0, 0.74, 0.62], [0.32, 0.22, 0.24], STEEL, T.metal);
}
/** 尖头草叶：一片一个三角形，根部深、叶尖亮 */
function blade(b, x, z, h, lean, turn, rgb, w = 0.035) {
  const c = Math.cos(turn),
    s = Math.sin(turn),
    tip = [x + s * lean, h, z + c * lean];
  const L = [x - c * w, 0, z + s * w],
    R = [x + c * w, 0, z - s * w];
  const up = [s * 0.25, 0.95, c * 0.25];
  for (const [p, q] of [
    [L, R],
    [R, L],
  ]) {
    const k = b.count;
    b.tri(p, q, tip, rgb, T.leaves, { normals: [up, up, up] });
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) b.a.color[(k + i) * 3 + j] *= 0.6;
  }
}
const hash = (i, s) => {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const tuft = (b, n, h, seed) => {
  for (let i = 0; i < n; i++)
    blade(
      b,
      (hash(i, seed) - 0.5) * 0.5,
      (hash(i, seed + 1) - 0.5) * 0.5,
      h * (0.6 + hash(i, seed + 2) * 0.7),
      0.05 + hash(i, seed + 3) * 0.16,
      hash(i, seed + 4) * 6.28,
      LEAF[i % 2 ? 1 : 0].map((v) => v * 1.25),
    );
};
const flower = (rgb, seed) => (b) => {
  tuft(b, 5, 0.2, seed);
  for (let i = 0; i < 3; i++) {
    const x = (hash(i, seed + 5) - 0.5) * 0.5,
      z = (hash(i, seed + 6) - 0.5) * 0.5,
      h = 0.24 + hash(i, seed + 7) * 0.16;
    rod(b, [x, 0, z], [x, h, z], 0.01, STEM, 3);
    lump(b, [x, h, z], 0.062, rgb, T.plaster, { squash: 0.6, detail: 0, bumpy: 0 });
  }
};
const make = (fn) => {
  const b = new MeshBuilder();
  fn(b);
  return smoothGeometry(b.finish());
};

/** 某种颜色的一丛野花 */
export const smoothFlower = (hex, seed) => make(flower(H(hex), seed));
/** 脚边草丛和野花的几何体，顺序和 grassTufts.js 一致 */
export const smoothTufts = () =>
  [
    (b) => tuft(b, 11, 0.26, 1),
    (b) => tuft(b, 13, 0.42, 2),
    flower(H('#ffd84a'), 3),
    flower(H('#ffffff'), 4),
    flower(H('#b56be0'), 5),
  ].map(make);

/** 名称 -> 几何体；没列出的沿用方块模型（棱已经由材质磨圆） */
export function smoothPropGeometry() {
  return {
    lamp: make((b) => {
      b.cylinder([0, 0, 0], 0.2, 0.15, 0.4, IRON, T.metal, { sides: 10 });
      b.cylinder([0, 0.4, 0], 0.075, 0.055, 5.2, IRON, T.metal, { sides: 8, cap: false });
      rod(b, [0, 5.55, 0], [0, 5.95, 0.35], 0.045, IRON, 6);
      rod(b, [0, 5.95, 0.35], [0, 6, 1.0], 0.04, IRON, 6);
      b.box([0, 5.92, 1.05], [0.3, 0.1, 0.66], IRON, T.metal);
      b.box([0, 5.87, 1.05], [0.23, 0.05, 0.54], GLOW, T.lamp, { glow: 1.6 });
    }),
    lampSmall: make((b) => {
      b.cylinder([0, 0, 0], 0.17, 0.12, 0.3, IRON, T.metal, { sides: 8 });
      b.cylinder([0, 0.3, 0], 0.055, 0.045, 2.6, IRON, T.metal, { sides: 8, cap: false });
      b.cylinder([0, 2.9, 0], 0.1, 0.17, 0.08, IRON, T.metal, { sides: 6 });
      b.cylinder([0, 2.98, 0], 0.13, 0.17, 0.4, GLOW, T.lamp, { sides: 6, glow: 1.6 });
      b.cylinder([0, 3.38, 0], 0.25, 0.03, 0.2, IRON, T.metal, { sides: 6 });
    }),
    bin: make((b) => {
      b.cylinder([0, 0, 0], 0.24, 0.27, 0.85, H('#3f7f6b'), T.metal, { sides: 12 });
      b.cylinder([0, 0.85, 0], 0.29, 0.29, 0.07, IRON, T.metal, { sides: 12 });
      b.cylinder([0, 0.92, 0], 0.27, 0.1, 0.12, IRON, T.metal, { sides: 12 });
    }),
    bench: make((b) => {
      for (const z of [-0.17, 0, 0.17]) b.box([0, 0.42, z], [1.7, 0.055, 0.14], WOOD, T.wood);
      for (const y of [0.62, 0.82]) b.box([0, y, -0.29], [1.7, 0.13, 0.045], WOOD, T.wood);
      for (const x of [-0.68, 0.68]) {
        b.box([x, 0, 0.14], [0.07, 0.42, 0.07], IRON, T.metal);
        b.box([x, 0, -0.2], [0.07, 0.42, 0.07], IRON, T.metal);
        b.box([x, 0.38, -0.02], [0.07, 0.05, 0.44], IRON, T.metal);
        rod(b, [x, 0.4, -0.24], [x, 0.97, -0.33], 0.03, IRON);
      }
    }),
    bike: make((b) => bike(b, H('#3a86c8'))),
    bikeShare: make((b) => bike(b, H('#f2b632'))),
    shrub: make((b) => {
      lump(b, [0, 0.34, 0], 0.5, LEAF[0], T.leaves_evergreen, { squash: 0.8, detail: 2, bumpy: 0.1 });
      lump(b, [0.32, 0.28, -0.18], 0.34, LEAF[1], T.leaves_evergreen, { squash: 0.85, seed: 2 });
      lump(b, [-0.3, 0.3, 0.24], 0.36, LEAF[2], T.leaves_evergreen, { squash: 0.85, seed: 4 });
    }),
    flowerbed: make((b) => {
      b.cylinder([0, 0, 0], 0.62, 0.66, 0.24, H('#c9b79a'), T.stone, { sides: 14 });
      b.cylinder([0, 0.2, 0], 0.56, 0.56, 0.06, SOIL, T.plaster, { sides: 14 });
      [
        ['#f0504f', -0.28, -0.22],
        ['#ffb52e', 0.26, -0.24],
        ['#f27fb2', 0, 0.06],
        ['#ffffff', -0.26, 0.28],
        ['#a66be0', 0.28, 0.26],
      ].forEach(([c, x, z], i) => {
        lump(b, [x, 0.32, z], 0.19, LEAF[1], T.leaves_evergreen, { squash: 0.7, detail: 0, seed: i });
        for (let k = 0; k < 3; k++)
          lump(b, [x + Math.sin(k * 2.1 + i) * 0.1, 0.46, z + Math.cos(k * 2.1 + i) * 0.1], 0.07, H(c), T.plaster, {
            squash: 0.7,
            detail: 0,
            bumpy: 0,
          });
      });
    }),
    reed: make((b) =>
      [
        [0, 0, 1.5],
        [0.18, 0.12, 1.2],
        [-0.16, 0.1, 1.35],
        [0.06, -0.2, 1.1],
        [-0.1, -0.12, 0.9],
      ].forEach(([x, z, h], i) => {
        blade(b, x, z, h * 0.95, 0.22, i * 1.9, LEAF[1], 0.045);
        blade(b, x + 0.03, z, h * 0.7, 0.3, i * 2.7 + 1, LEAF[0], 0.04);
        if (i < 4) {
          rod(b, [x, 0, z], [x, h, z], 0.014, STEM, 4);
          b.cylinder([x, h, z], 0.042, 0.036, 0.24, H('#8a5a34'), T.plaster, { sides: 7 });
        }
      }),
    ),
    lotusLeaf: make((b) => {
      rod(b, [0, 0.05, 0], [0, 0.4, 0], 0.018, STEM, 4);
      b.cylinder([0, 0.36, 0], 0.08, 0.44, 0.08, LEAF[1], T.plaster, { sides: 14 });
    }),
    lotus: make((b) => {
      rod(b, [0, 0.05, 0], [0, 0.72, 0], 0.02, STEM, 4);
      for (let k = 0; k < 8; k++) {
        const a = k * 0.785;
        blade(b, Math.sin(a) * 0.03, Math.cos(a) * 0.03, 0, 0, 0, STEM, 0);
        lump(b, [Math.sin(a) * 0.13, 0.8, Math.cos(a) * 0.13], 0.085, H(k % 2 ? '#ff9ec4' : '#ff7fb0'), T.plaster, {
          squash: 1.5,
          detail: 0,
          bumpy: 0,
        });
      }
      lump(b, [0, 0.8, 0], 0.07, H('#ffd85a'), T.plaster, { detail: 0, bumpy: 0 });
      b.cylinder([0.36, 0.3, 0.24], 0.08, 0.4, 0.07, LEAF[1], T.plaster, { sides: 14 });
    }),
    rock: make((b) => {
      lump(b, [0, 0.35, 0], 0.85, H('#a39f96'), T.plaster, { squash: 0.7, flat: true, bumpy: 0.16 });
      lump(b, [0.75, 0.2, 0.3], 0.45, H('#928f88'), T.plaster, { squash: 0.7, flat: true, bumpy: 0.16, seed: 3 });
    }),
  };
}
