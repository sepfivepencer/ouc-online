// 用小方盒拼小物件（路灯、长椅、课桌……），输出和体素材质兼容的几何体（position/normal/color/tile/glow）。
// 1 单位 = 1 米，可以有小数，所以比 1 米的方块精细得多。原点在底面中心。
import * as THREE from 'three';
import { COLORS } from './palette.js';
import { TILE_ID } from './tiles.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function paletteRgb(index) {
  return [0, 1, 2].map((k) => lin(COLORS[index * 3 + k] / 255));
}

/**
 * scripts/polyhaven.py 生成的模型 -> boxGeometry 的输入
 * @param {{cell:number, colors:string[], boxes:number[][]}} m 每个盒子是 [x, y, z, 宽, 高, 深, 颜色下标]，单位是格
 * @param {{glow?:(y:number)=>number, gain?:number}} [opts] glow 按高度（米）决定是否发光；gain 提亮（照片贴图里带阴影，直接用会偏暗）
 */
export function modelBoxes(m, { glow, gain = 1 } = {}) {
  const rgb = m.colors.map((h) => [1, 3, 5].map((i) => Math.min(1, lin(parseInt(h.slice(i, i + 2), 16) / 255) * gain)));
  return m.boxes.map(([x, y, z, w, h, d, c]) => ({
    at: [(x + w / 2) * m.cell, y * m.cell, (z + d / 2) * m.cell],
    size: [w * m.cell, h * m.cell, d * m.cell],
    c: rgb[c],
    glow: glow?.(y * m.cell) ?? 0,
  }));
}

const FACES = [
  [
    [1, 0, 0],
    [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
  ],
  [
    [-1, 0, 0],
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  ],
  [
    [0, 1, 0],
    [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
  ],
  [
    [0, -1, 0],
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  ],
  [
    [0, 0, 1],
    [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  ],
  [
    [0, 0, -1],
    [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
  ],
];

/**
 * @param {Array<{at:[number,number,number], size:[number,number,number], c:number|[number,number,number], tile?:string, glow?:number}>} boxes
 *   at = 底面中心；c = 调色板编号或线性 RGB
 */
export function boxGeometry(boxes) {
  const pos = [],
    nrm = [],
    col = [],
    tile = [],
    glow = [],
    index = [];
  const uvm = [],
    bev = []; // 细腻画风用：面内坐标（米）、到四条棱的距离（1/64 米）
  for (const b of boxes) {
    const rgb = Array.isArray(b.c) ? b.c : paletteRgb(b.c);
    const [w, h, d] = b.size,
      [cx, y0, cz] = b.at;
    for (const [n, corners] of FACES) {
      const base = pos.length / 3;
      const shade = n[1] === 1 ? 1 : n[1] === -1 ? 0.6 : 0.9;
      for (const [x, y, z] of corners) {
        pos.push(cx + (x - 0.5) * w, y0 + y * h, cz + (z - 0.5) * d);
        nrm.push(...n);
        col.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade);
        tile.push(TILE_ID[b.tile ?? 'plaster']);
        glow.push(b.glow ?? 0);
      }
      const P = (k) => corners[k].map((v, a) => v * b.size[a]);
      const span = (i, j) => {
        const p = P(i),
          q = P(j);
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      };
      const fw = span(0, 1),
        fh = span(0, 3);
      for (const [u, v] of [
        [0, 0],
        [fw, 0],
        [fw, fh],
        [0, fh],
      ]) {
        uvm.push(u, v);
        bev.push(u * 64, (fw - u) * 64, v * 64, (fh - v) * 64);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('tile', new THREE.Float32BufferAttribute(tile, 1));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  const n = pos.length / 3;
  g.setAttribute('uvm', new THREE.Float32BufferAttribute(uvm, 2));
  g.setAttribute('bev', new THREE.Float32BufferAttribute(bev, 4));
  g.setAttribute('occ', new THREE.BufferAttribute(new Uint16Array(n * 4).fill(25600), 4));
  g.setAttribute('fac', new THREE.BufferAttribute(new Uint8Array(n * 4), 4));
  g.setAttribute('bid', new THREE.BufferAttribute(new Uint8Array(n), 1));
  g.setIndex(index);
  return g;
}
