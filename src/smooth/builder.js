// 细腻画风的网格拼装器：四边形、三角形、倒角方盒、沿轮廓挤出的线脚。输出 TypedArray，可以在 Worker 里跑。
//
// 每个顶点除了位置、法线、颜色，还带：
//   tile   材质编号（tiles.js 的图块编号，或 FACADE 起的外墙编号）
//   uvm    材质坐标（米）；外墙是（第几个开间，第几层）
//   bev    到四条边的距离（左右下上，米）：这条边是外凸的棱，着色器把棱磨圆
//   occ    同上：这条边是内凹的角，着色器画出柔和的暗部
//   fac    外墙参数：开间宽、层高、随机种子、开间数
//   bid    建筑编号，进楼时整栋隐藏
import { COLORS } from '../engine/palette.js';
import { TILE_ID } from '../engine/tiles.js';

/** 没有棱的边：给一个很远的距离 */
export const FAR = 400;
const Q = 64; // 距离按 1/64 米存成整数
export const EDGE_SCALE = 1 / Q;
export const FAC_SCALE = 1 / 32;

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** 调色板编号 -> 线性 RGB */
export const rgbOf = (index) => [0, 1, 2].map((k) => lin(COLORS[index * 3 + k] / 255));
/** '#rrggbb' -> 线性 RGB */
export const hexRgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const NO_FAC = [0, 0, 0, 0];
const NO_EDGE = [0, 0, 0, 0];

/** 每个顶点的数据：名字 -> [分量数, 数组类型] */
const LAYOUT = {
  position: [3, Float32Array],
  normal: [3, Int8Array],
  color: [3, Uint16Array],
  tile: [1, Uint8Array],
  glow: [1, Float32Array],
  uvm: [2, Float32Array],
  bev: [4, Int16Array],
  occ: [4, Int16Array],
  fac: [4, Uint8Array],
  bid: [1, Uint16Array],
};
const edge = (on, d) => (on && d < FAR ? d * Q : FAR * Q);

export class MeshBuilder {
  constructor() {
    this.count = 0;
    this.indexCount = 0;
    this.id = 0;
    this.room = 0;
    this.a = Object.fromEntries(Object.entries(LAYOUT).map(([k, [, Type]]) => [k, new Type(0)]));
    this.index = new Uint32Array(0);
  }

  /** 预留空间；不够就翻倍，数组始终是紧凑的定长类型，比普通数组快几倍也省内存 */
  reserve(vertices, indices) {
    if (this.count + vertices > this.room) {
      this.room = Math.max(256, this.room * 2, this.count + vertices);
      for (const [k, [n, Type]] of Object.entries(LAYOUT)) {
        const b = new Type(this.room * n);
        b.set(this.a[k].subarray(0, this.count * n));
        this.a[k] = b;
      }
    }
    if (this.indexCount + indices > this.index.length) {
      const b = new Uint32Array(Math.max(512, this.index.length * 2, this.indexCount + indices));
      b.set(this.index.subarray(0, this.indexCount));
      this.index = b;
    }
  }

  /** 棱和角的距离由调用者填；先调用 reserve */
  vertex(p, n, rgb, tile, u, v, glow, fac) {
    const i = this.count++,
      i3 = i * 3,
      i4 = i * 4,
      a = this.a;
    a.position[i3] = p[0];
    a.position[i3 + 1] = p[1];
    a.position[i3 + 2] = p[2];
    // 退化的面求不出法线：给个朝上的，长度为 0 的法线在着色器里会变成 NaN，被泛光抹成一大块黑
    const ok = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) > 0.1;
    a.normal[i3] = ok ? n[0] * 127 : 0;
    a.normal[i3 + 1] = ok ? n[1] * 127 : 127;
    a.normal[i3 + 2] = ok ? n[2] * 127 : 0;
    for (let k = 0; k < 3; k++) a.color[i3 + k] = Math.min(1, rgb[k]) * 65535;
    a.tile[i] = tile;
    a.glow[i] = glow;
    a.bid[i] = this.id;
    a.uvm[i * 2] = u;
    a.uvm[i * 2 + 1] = v;
    for (let k = 0; k < 4; k++) {
      a.bev[i4 + k] = FAR * Q;
      a.occ[i4 + k] = FAR * Q;
      a.fac[i4 + k] = fac[k];
    }
    return i;
  }

  /**
   * 四边形，从外面看逆时针：p0 左下、p1 右下、p2 右上、p3 左上。
   * bev / occ：[左, 右, 下, 上] 哪几条边是外凸棱 / 内凹角。
   * @param {{uv?:number[][], bev?:number[], occ?:number[], glow?:number, normals?:number[][], fac?:number[]}} [o]
   */
  quad(p0, p1, p2, p3, rgb, tile, o = {}) {
    const w = len(sub(p1, p0)),
      h = len(sub(p3, p0));
    const n = o.normals ? null : unit(cross(sub(p1, p0), sub(p3, p0)));
    const uv = o.uv,
      B = o.bev ?? NO_EDGE,
      O = o.occ ?? NO_EDGE,
      glow = o.glow ?? 0,
      fac = o.fac ?? NO_FAC;
    this.reserve(4, 6);
    const base = this.count,
      { bev, occ } = this.a;
    for (let k = 0; k < 4; k++) {
      const right = k === 1 || k === 2,
        up = k > 1;
      const i =
        this.vertex(
          k === 0 ? p0 : k === 1 ? p1 : k === 2 ? p2 : p3,
          n ?? o.normals[k],
          rgb,
          tile,
          uv ? uv[k][0] : right ? w : 0,
          uv ? uv[k][1] : up ? h : 0,
          glow,
          fac,
        ) * 4;
      const l = right ? w : 0,
        d = up ? h : 0;
      bev[i] = edge(B[0], l);
      bev[i + 1] = edge(B[1], w - l);
      bev[i + 2] = edge(B[2], d);
      bev[i + 3] = edge(B[3], h - d);
      occ[i] = edge(O[0], l);
      occ[i + 1] = edge(O[1], w - l);
      occ[i + 2] = edge(O[2], d);
      occ[i + 3] = edge(O[3], h - d);
    }
    const x = this.index,
      j = this.indexCount;
    x[j] = base;
    x[j + 1] = base + 1;
    x[j + 2] = base + 2;
    x[j + 3] = base;
    x[j + 4] = base + 2;
    x[j + 5] = base + 3;
    this.indexCount += 6;
  }

  tri(p0, p1, p2, rgb, tile, o = {}) {
    const n = o.normals ? null : unit(cross(sub(p1, p0), sub(p2, p0)));
    this.reserve(3, 3);
    const base = this.count;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? p0 : k === 1 ? p1 : p2,
        uv = o.uv?.[k];
      const i =
        this.vertex(p, n ?? o.normals[k], rgb, tile, uv ? uv[0] : p[0], uv ? uv[1] : p[2], o.glow ?? 0, NO_FAC) * 4;
      if (o.bevd) for (let e = 0; e < 4; e++) this.a.bev[i + e] = Math.min(FAR, o.bevd[k][e]) * Q;
      this.index[this.indexCount++] = base + k;
    }
  }

  /**
   * 倒角方盒：底面中心 at，尺寸 size，绕竖轴转 rot（弧度）。grounded：底边贴着地面，画接触暗部
   * @param {{rot?:number, grounded?:boolean, glow?:number, top?:number, skip?:string, topTile?:number}} [o]
   */
  box(at, size, rgb, tile, o = {}) {
    const [w, h, d] = size,
      c = Math.cos(o.rot ?? 0),
      s = Math.sin(o.rot ?? 0);
    const P = (x, y, z) => [at[0] + x * w * c + z * d * s, at[1] + y * h, at[2] - x * w * s + z * d * c];
    const occ = o.grounded ? [0, 0, 1, 0] : NO_EDGE,
      bev = o.grounded ? [1, 1, 0, 1] : [1, 1, 1, 1];
    const e = { bev, occ, glow: o.glow };
    this.quad(P(-0.5, 0, 0.5), P(0.5, 0, 0.5), P(0.5, 1, 0.5), P(-0.5, 1, 0.5), rgb, tile, e);
    this.quad(P(0.5, 0, -0.5), P(-0.5, 0, -0.5), P(-0.5, 1, -0.5), P(0.5, 1, -0.5), rgb, tile, e);
    this.quad(P(0.5, 0, 0.5), P(0.5, 0, -0.5), P(0.5, 1, -0.5), P(0.5, 1, 0.5), rgb, tile, e);
    this.quad(P(-0.5, 0, -0.5), P(-0.5, 0, 0.5), P(-0.5, 1, 0.5), P(-0.5, 1, -0.5), rgb, tile, e);
    this.quad(P(-0.5, 1, 0.5), P(0.5, 1, 0.5), P(0.5, 1, -0.5), P(-0.5, 1, -0.5), rgb, o.topTile ?? tile, {
      bev: [1, 1, 1, 1],
      glow: o.glow,
    });
    if (!o.grounded)
      this.quad(
        P(-0.5, 0, -0.5),
        P(0.5, 0, -0.5),
        P(0.5, 0, 0.5),
        P(-0.5, 0, 0.5),
        rgb.map((v) => v * 0.6),
        tile,
        { bev: [1, 1, 1, 1], glow: o.glow },
      );
  }

  /** 圆柱 / 圆台，侧面平滑 */
  cylinder(at, r0, r1, h, rgb, tile, o = {}) {
    const n = o.sides ?? 10;
    const slope = (r0 - r1) / h;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28319,
        b = ((k + 1) / n) * 6.28319;
      const P = (t, r, y) => [at[0] + Math.sin(t) * r, at[1] + y, at[2] + Math.cos(t) * r];
      const N = (t) => unit([Math.sin(t), slope, Math.cos(t)]);
      this.quad(P(a, r0, 0), P(b, r0, 0), P(b, r1, h), P(a, r1, h), rgb, tile, {
        normals: [N(a), N(b), N(b), N(a)],
        uv: [
          [a * r0, 0],
          [b * r0, 0],
          [b * r0, h],
          [a * r0, h],
        ],
        bev: o.cap === false ? NO_EDGE : [0, 0, 0, 1],
        glow: o.glow,
      });
      if (o.cap !== false) this.tri([at[0], at[1] + h, at[2]], P(a, r1, h), P(b, r1, h), rgb, tile, { glow: o.glow });
    }
  }

  /** 取出紧凑的数组，之后不能再往里加 */
  finish() {
    if (!this.count) return null;
    const out = { index: this.index.slice(0, this.indexCount) };
    for (const [k, [n]] of Object.entries(LAYOUT)) out[k] = this.a[k].slice(0, this.count * n);
    this.a = this.index = null;
    return out;
  }
}

export { TILE_ID };
