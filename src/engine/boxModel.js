// 用小方盒拼小物件（路灯、长椅、课桌……），输出和体素材质兼容的几何体（position/normal/color/tile/glow）。
// 1 单位 = 1 米，可以有小数，所以比 1 米的方块精细得多。原点在底面中心。
import * as THREE from 'three';
import { COLORS } from './palette.js';
import { TILE_ID } from './tiles.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function paletteRgb(index) {
  return [0, 1, 2].map((k) => lin(COLORS[index * 3 + k] / 255));
}

const FACES = [
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]]
];

/**
 * @param {Array<{at:[number,number,number], size:[number,number,number], c:number|[number,number,number], tile?:string, glow?:number}>} boxes
 *   at = 底面中心；c = 调色板编号或线性 RGB
 */
export function boxGeometry(boxes) {
  const pos = [], nrm = [], col = [], tile = [], glow = [], index = [];
  for (const b of boxes) {
    const rgb = Array.isArray(b.c) ? b.c : paletteRgb(b.c);
    const [w, h, d] = b.size, [cx, y0, cz] = b.at;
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
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('tile', new THREE.Float32BufferAttribute(tile, 1));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  g.setIndex(index);
  return g;
}
