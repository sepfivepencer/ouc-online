// 32×32 像素材质图集：规则图案（砖缝、瓦片、玻璃）由程序画，草地、沙子、树皮等自然材质来自 Poly Haven（CC0，见 scripts/polyhaven.py）。每块纹理是亮度图（灰度，平均约 0.85），
// 在着色器里乘以方块的调色板颜色，所以同一种纹理可以给不同颜色的墙、屋顶使用。
import * as THREE from 'three';
import { TILE_NAMES, ATLAS_COLS } from './tiles.js';
import { mulberry32 } from './rng.js';
import photo from '../../data/assets/textures.json';

export const TILE = 32;
const P = 16; // 程序画的图案是 16×16，放大一倍使用
export const TEX_MEAN = 0.85;

/** 每种纹理：返回亮度（0-1.15），坐标按 16×16 画 */
const PAINTERS = {
  grass_top: (r) => grid(() => 0.82 + (r() - 0.5) * 0.18 + (r() < 0.08 ? 0.15 : 0) - (r() < 0.06 ? 0.12 : 0)),
  grass_side: (r) => grid((x, y) => 0.8 + (r() - 0.5) * 0.16 + (y > 12 && r() < 0.4 ? -0.1 : 0)),
  soil: (r) => grid(() => 0.78 + (r() - 0.5) * 0.25),
  paving: (r) => {
    const t = Array.from({ length: 4 }, () => (r() - 0.5) * 0.08);
    return grid((x, y) => (x % 8 === 0 || y % 8 === 0 ? 0.68 : 0.9 + t[(x >> 3) + 2 * (y >> 3)] + (r() - 0.5) * 0.05));
  },
  asphalt: (r) => grid(() => 0.84 + (r() - 0.5) * 0.16 + (r() < 0.04 ? 0.14 : 0)),
  brick: (r) => {
    const shade = Array.from({ length: 16 }, () => (r() - 0.5) * 0.12);
    return grid((x, y) => {
      const row = y >> 2,
        off = row & 1 ? 4 : 0;
      if (y % 4 === 3 || (x + off) % 8 === 7) return 0.62;
      return 0.92 + shade[row * 2 + (((x + off) >> 3) & 1)] + (r() - 0.5) * 0.05;
    });
  },
  brick_top: (r) => grid(() => 0.86 + (r() - 0.5) * 0.1),
  stone: (r) => grid((x, y) => (y % 8 === 7 || (x + (y >> 3) * 8) % 16 === 15 ? 0.74 : 0.92 + (r() - 0.5) * 0.06)),
  plaster: (r) => grid(() => 0.88 + (r() - 0.5) * 0.07),
  plaster_top: (r) => grid(() => 0.84 + (r() - 0.5) * 0.08),
  roof_tile: (r) =>
    grid((x, y) => {
      const yy = y % 4,
        xx = (x + ((y >> 2) & 1) * 2) % 4;
      const curve = yy === 3 ? 0.62 : yy === 0 ? 1.02 : 0.9;
      return curve - (xx === 0 ? 0.08 : 0) + (r() - 0.5) * 0.04;
    }),
  roof_metal: (r) => grid((x) => (x % 4 === 0 ? 1.05 : x % 4 === 1 ? 0.72 : 0.88) + (r() - 0.5) * 0.04),
  glass: () =>
    grid((x, y) => {
      if (x === 0 || y === 0 || x === 15 || y === 15) return 0.55;
      if (x + y === 10 || x + y === 11 || x + y === 18) return 1.12;
      return 0.92;
    }),
  window: () =>
    grid((x, y) => {
      if (x <= 1 || y <= 1 || x >= 14 || y >= 14) return 1.08; // 窗框（浅色）
      if (x === 7 || x === 8 || y === 7) return 0.95; // 中梃
      return x + y < 12 && x > y - 2 ? 0.98 : 0.8; // 玻璃反光
    }),
  wood: (r) => {
    const g = Array.from({ length: 4 }, () => (r() - 0.5) * 0.1);
    return grid((x, y) => (x % 4 === 3 ? 0.66 : 0.88 + g[x >> 2] + Math.sin(y * 0.9 + x) * 0.04));
  },
  wood_top: () =>
    grid((x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5);
      return 0.82 + Math.sin(d * 1.6) * 0.08;
    }),
  metal: (r) => grid((x, y) => 0.86 + Math.sin(y * 1.7) * 0.03 + (r() - 0.5) * 0.04),
  leaves: (r) =>
    grid(() => {
      const v = r();
      return v < 0.12 ? 0.55 : v > 0.9 ? 1.08 : 0.84 + (r() - 0.5) * 0.12;
    }),
  planks: (r) => {
    // 横向错缝木地板
    const g = Array.from({ length: 8 }, () => (r() - 0.5) * 0.12);
    return grid((x, y) => {
      const row = y >> 2;
      if (y % 4 === 3 || (x + row * 6) % 16 === 0) return 0.74;
      return 0.9 + g[row + ((x + row * 6) % 16 > 8 ? 4 : 0)] + (r() - 0.5) * 0.03;
    });
  },
  floor_tile: (r) => {
    const t = Array.from({ length: 4 }, () => (r() - 0.5) * 0.05);
    return grid((x, y) => (x % 8 === 7 || y % 8 === 7 ? 0.74 : 0.92 + t[(x >> 3) + 2 * (y >> 3)] + (r() - 0.5) * 0.02));
  },
  glass_clear: () => grid((x, y) => (x === 0 || y === 0 || x === 15 || y === 15 ? 0.6 : 1)),
  bark: (r) => {
    const c = Array.from({ length: 16 }, () => (r() - 0.5) * 0.2);
    return grid((x) => 0.82 + c[x] + (r() - 0.5) * 0.06);
  },
  bark_top: () =>
    grid((x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5);
      return d > 7 ? 0.7 : 0.9 + Math.sin(d * 2) * 0.06;
    }),
  water: () => grid((x, y) => 0.86 + Math.sin(x * 0.8 + Math.sin(y * 0.6) * 2) * 0.07),
  lamp: () =>
    grid((x, y) => {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      return d > 6 ? 0.7 : 1.1;
    }),
  decor: (r) => grid((x, y) => (x === 0 || y === 0 ? 1.1 : x === 15 || y === 15 ? 0.7 : 0.92 + (r() - 0.5) * 0.06)),
};

function grid(fn) {
  const small = new Float32Array(P * P);
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) small[y * P + x] = fn(x, y);
  const out = new Float32Array(TILE * TILE),
    k = TILE / P;
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) out[y * TILE + x] = small[Math.floor(y / k) * P + Math.floor(x / k)];
  return out;
}

/** 照片材质：0-255 对应亮度 0-1.15 */
function photoTile(name) {
  const t = photo.items[name];
  return t ? Float32Array.from(atob(t.data), (c) => (c.charCodeAt(0) / 255) * 1.15) : null;
}

/** 生成图集像素（RGBA），可在 Node 测试里调用 */
export function buildAtlasPixels(seed = 1337) {
  const rows = Math.ceil(TILE_NAMES.length / ATLAS_COLS);
  const W = ATLAS_COLS * TILE,
    H = rows * TILE;
  const px = new Uint8Array(W * H * 4);
  TILE_NAMES.forEach((name, i) => {
    const r = mulberry32(seed + i * 7919);
    const lum =
      photoTile(name) ?? (PAINTERS[name] || (name.startsWith('leaves') ? PAINTERS.leaves : PAINTERS.plaster))(r);
    const ox = (i % ATLAS_COLS) * TILE,
      oy = Math.floor(i / ATLAS_COLS) * TILE;
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        // 亮度 0-1.15 映射到 0-255（着色器里再乘 1.15 还原）
        const v = Math.max(0, Math.min(255, Math.round((lum[y * TILE + x] / 1.15) * 255)));
        const k = ((oy + y) * W + ox + x) * 4;
        px[k] = px[k + 1] = px[k + 2] = v;
        px[k + 3] = 255;
      }
  });
  return { pixels: px, width: W, height: H, cols: ATLAS_COLS, rows };
}

export function createAtlasTexture() {
  const { pixels, width, height, cols, rows } = buildAtlasPixels();
  const tex = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData = { cols, rows };
  return tex;
}
