// 原创默认皮肤（程序绘制，64×64）：穿校服的学生、运动服学生、白衬衫学生。
import { boxFaces } from './skinLayout.js';
import { mulberry32 } from '../../engine/rng.js';

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]; };
const FACE = { px: 0, nx: 1, top: 2, bottom: 3, front: 4, back: 5 };

function canvas() {
  const px = new Uint8ClampedArray(64 * 64 * 4);
  const r = mulberry32(42);
  return {
    px,
    set(x, y, c, jitter = 0) {
      if (!c) return;
      const k = (y * 64 + x) * 4;
      const j = jitter ? Math.round((r() - 0.5) * jitter) : 0;
      px[k] = Math.max(0, Math.min(255, c[0] + j)); px[k + 1] = Math.max(0, Math.min(255, c[1] + j));
      px[k + 2] = Math.max(0, Math.min(255, c[2] + j)); px[k + 3] = c[3] ?? 255;
    },
    /** 给一个盒子的每个面上色：fn(face, x, y, w, h) -> 颜色 */
    part(uv, size, fn, jitter = 8) {
      boxFaces(uv, size).forEach(([x0, y0, x1, y1], f) => {
        const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
        const w = bx - ax, h = by - ay;
        for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) this.set(x, y, fn(f, x - ax, y - ay, w, h), jitter);
      });
    }
  };
}

function paintHead(c, { skin, hair, eyes, glasses, ponytail }) {
  c.part([0, 0], [8, 8, 8], (f, x, y) => {
    if (f === FACE.top) return hair;
    if (f === FACE.bottom) return skin;
    if (f === FACE.back) return y < 7 ? hair : skin;
    if (f === FACE.px || f === FACE.nx) return y < 3 || (y < 5 && (f === FACE.px ? x > 4 : x < 3)) ? hair : skin;
    // 正面
    if (y < 2) return hair;
    if (y === 2 && (x < 2 || x > 5)) return hair;
    if (y === 4 && (x === 2 || x === 5)) return eyes;
    if (y === 4 && (x === 1 || x === 6)) return [255, 255, 255, 255];
    if (glasses && y === 3 && x >= 1 && x <= 6) return glasses;
    if (glasses && y === 4 && (x === 3 || x === 4)) return glasses;
    if (y === 6 && x >= 3 && x <= 4) return hex('#b86a5a');
    return skin;
  });
  if (ponytail) {
    // 外层：马尾
    c.part([32, 0], [8, 8, 8], (f, x, y) => (f === FACE.back && x >= 3 && x <= 4 && y >= 3 ? hair : null), 0);
  }
}

const BUILDERS = {
  /** 蓝色校服 */
  uniform(c) {
    const skin = hex('#e8b796'), navy = hex('#24365f'), white = hex('#f1f1ec'), pants = hex('#1e2638'), shoe = hex('#efefef');
    paintHead(c, { skin, hair: hex('#1f1a17'), eyes: hex('#2b2b2b') });
    c.part([16, 16], [8, 12, 4], (f, x, y) => {
      if (f === FACE.front) {
        if (y < 2 && (x === 3 || x === 4)) return white;        // 领口
        if (x === 3 || x === 4) return y < 11 ? hex('#1a2a4c') : navy; // 拉链
        if (y === 2 && (x === 1 || x === 6)) return hex('#d8c26a'); // 胸前小标（纯色块，不是校徽）
      }
      if (y >= 10) return hex('#1a2a4c');
      return navy;
    });
    for (const uv of [[40, 16], [32, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 10 ? skin : y === 1 ? white : navy));
    for (const uv of [[0, 16], [16, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 10 ? shoe : pants));
  },
  /** 红色运动服 */
  track(c) {
    const skin = hex('#d9a07e'), red = hex('#c0392b'), white = hex('#f4f4f4'), pants = hex('#2a2a30'), shoe = hex('#c0392b');
    paintHead(c, { skin, hair: hex('#5a3a22'), eyes: hex('#2b2b2b'), ponytail: true });
    c.part([16, 16], [8, 12, 4], (f, x, y) => {
      if (f === FACE.front && (x === 3 || x === 4)) return white;
      if (f === FACE.front && y === 0) return white;
      return red;
    });
    for (const uv of [[40, 16], [32, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 11 ? skin : (f === FACE.px || f === FACE.nx) && x === 1 ? white : red));
    for (const uv of [[0, 16], [16, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 10 ? (y === 11 ? white : shoe) : (f === FACE.px || f === FACE.nx) && x === 1 ? white : pants));
  },
  /** 白衬衫 + 背包 */
  shirt(c) {
    const skin = hex('#f0c8a8'), shirt = hex('#f2f2f0'), tie = hex('#2f6b4f'), pants = hex('#b39b72'), shoe = hex('#5a3c28'), bag = hex('#3b6fb6');
    paintHead(c, { skin, hair: hex('#2a2320'), eyes: hex('#2b2b2b'), glasses: hex('#3a3a3a') });
    c.part([16, 16], [8, 12, 4], (f, x, y) => {
      if (f === FACE.front && (x === 3 || x === 4) && y < 8) return tie;
      if (f === FACE.back && x >= 1 && x <= 6 && y >= 1 && y <= 9) return y === 1 || x === 1 || x === 6 ? hex('#2d5a99') : bag;
      if ((f === FACE.px || f === FACE.nx) && y < 2) return bag; // 背带
      if (y >= 11) return hex('#4a3a2a'); // 腰带
      return shirt;
    });
    for (const uv of [[40, 16], [32, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 5 ? skin : shirt));
    for (const uv of [[0, 16], [16, 48]]) c.part(uv, [4, 12, 4], (f, x, y) => (y >= 10 ? shoe : pants));
  }
};

export const DEFAULT_SKINS = [
  { id: 'default-uniform', name: '校服学生', slim: false, paint: 'uniform' },
  { id: 'default-track', name: '运动服学生', slim: false, paint: 'track' },
  { id: 'default-shirt', name: '白衬衫学生', slim: false, paint: 'shirt' }
];

/** @returns {Uint8ClampedArray} 64×64 RGBA */
export function paintDefaultSkin(kind) {
  const c = canvas();
  BUILDERS[kind](c);
  return c.px;
}
