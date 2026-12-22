// 区块网格生成：greedy meshing（合并相邻的同类面）+ 只生成可见面 + 逐顶点环境光遮蔽。
// 输出纯 TypedArray，可以在 Worker 里跑，再把 buffer 转交给主线程。
import { TYPE_OF, TYPE_NAMES, TYPE_INFO, COLORS } from './palette.js';
import { tileFor } from './tiles.js';

// 每个调色板编号的属性表（查表比查对象快）
const OPAQUE = new Uint8Array(256); // 不透明：挡住邻面、参与 AO
const TRANS = new Uint8Array(256); // 透明：玻璃、水
const GLOW = new Uint8Array(256); // 夜间发光
const LIN = new Float32Array(256 * 3); // 线性空间颜色
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
for (let i = 1; i < 256; i++) {
  const t = TYPE_OF[i];
  if (t < 0) continue;
  const info = TYPE_INFO[TYPE_NAMES[t]];
  TRANS[i] = info.transparent ? 1 : 0;
  OPAQUE[i] = info.transparent ? 0 : 1;
  GLOW[i] = info.emissive ? 1 : 0;
  for (let c = 0; c < 3; c++) LIN[i * 3 + c] = srgbToLinear(COLORS[i * 3 + c] / 255);
}
const AO_CURVE = [0.45, 0.65, 0.82, 1.0];

/**
 * 把区块和周围一圈复制到带 1 格边框的体积里，网格生成时就不用跨区块查询。
 * @param {import('./world.js').World} world
 * @param {import('./world.js').Chunk} chunk
 */
export function paddedVolume(world, chunk) {
  const S = chunk.size;
  const H = chunk.topY() + 1;
  const PX = S + 2,
    PY = H + 2;
  const vol = new Uint8Array(PX * PY * PX);
  const ox = chunk.cx * S,
    oz = chunk.cz * S;
  for (let z = -1; z <= S; z++) {
    for (let x = -1; x <= S; x++) {
      const inside = x >= 0 && x < S && z >= 0 && z < S;
      const src = inside ? chunk : world.chunkAt(Math.floor((ox + x) / S), Math.floor((oz + z) / S));
      if (!src) continue;
      const lx = inside ? x : ox + x - src.cx * S,
        lz = inside ? z : oz + z - src.cz * S;
      const hh = Math.min(H + 1, src.height);
      for (let y = 0; y < hh; y++) {
        const v = src.data[(y * S + lz) * S + lx];
        if (v) vol[((y + 1) * PX + (z + 1)) * PX + (x + 1)] = v;
      }
    }
  }
  return { vol, S, H, PX, PY };
}

/**
 * @returns {{opaque: MeshArrays|null, transparent: MeshArrays|null, faces:number}}
 * @typedef {{position:Float32Array, normal:Float32Array, color:Float32Array, tile:Float32Array, glow:Float32Array, index:Uint32Array}} MeshArrays
 */
export function meshChunk(world, chunk, opts = {}) {
  const { vol, S, H, PX } = paddedVolume(world, chunk);
  const ao = opts.ao !== false;
  const at = (x, y, z) => (y < 0 ? 255 : vol[((y + 1) * PX + (z + 1)) * PX + (x + 1)]); // y<0：视为实心地下
  const occ = (x, y, z) => (y < 0 ? 1 : OPAQUE[vol[((y + 1) * PX + (z + 1)) * PX + (x + 1)]]);

  const out = [makeBuilder(), makeBuilder()]; // 0 不透明，1 透明
  const dims = [S, H, S];
  const q = [0, 0, 0];
  const pos = [0, 0, 0];
  let faces = 0;

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3,
      v = (d + 2) % 3;
    // 让侧面的 v 轴尽量是 y（纹理朝上）：d=0 时 u=y,v=z -> 交换
    const U = d === 0 ? 2 : u,
      V = d === 0 ? 1 : v;
    const du = dims[U],
      dv = dims[V];
    const mask = new Int32Array(du * dv);
    for (const sign of [1, -1]) {
      q[0] = q[1] = q[2] = 0;
      q[d] = sign;
      for (let s = 0; s < dims[d]; s++) {
        // 1) 构造这一层的面掩码
        let n = 0;
        for (let j = 0; j < dv; j++) {
          for (let i = 0; i < du; i++, n++) {
            pos[d] = s;
            pos[U] = i;
            pos[V] = j;
            const a = at(pos[0], pos[1], pos[2]);
            mask[n] = 0;
            if (!a || a === 255) continue;
            const b = at(pos[0] + q[0], pos[1] + q[1], pos[2] + q[2]);
            let visible;
            if (OPAQUE[a]) visible = b !== 255 && !OPAQUE[b];
            else visible = b !== 255 && !OPAQUE[b] && b !== a && !(TRANS[b] && TYPE_OF[b] === TYPE_OF[a]);
            if (!visible) continue;
            let aoBits = 0xff; // 4 个角都是 3
            if (ao && OPAQUE[a]) {
              const px = pos[0] + q[0],
                py = pos[1] + q[1],
                pz = pos[2] + q[2];
              aoBits = 0;
              let c = 0;
              for (const [su, sv] of [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
              ]) {
                const t1 = [px, py, pz];
                t1[U] += su;
                const t2 = [px, py, pz];
                t2[V] += sv;
                const t3 = [px, py, pz];
                t3[U] += su;
                t3[V] += sv;
                const s1 = occ(t1[0], t1[1], t1[2]),
                  s2 = occ(t2[0], t2[1], t2[2]),
                  s3 = occ(t3[0], t3[1], t3[2]);
                const val = s1 && s2 ? 0 : 3 - (s1 + s2 + s3);
                aoBits |= val << (c * 2);
                c++;
              }
            }
            mask[n] = a | (aoBits << 8) | (1 << 16);
          }
        }
        // 2) 贪心合并：同一个方块、AO 四角相同（且四角一致）才合并
        n = 0;
        for (let j = 0; j < dv; j++) {
          for (let i = 0; i < du;) {
            const m = mask[n];
            if (!m) {
              i++;
              n++;
              continue;
            }
            const aoBits = (m >> 8) & 0xff;
            const uniform = aoBits === 0xff || aoBits === 0 || aoBits === 0x55 || aoBits === 0xaa;
            let w = 1;
            if (uniform) while (i + w < du && mask[n + w] === m) w++;
            let h = 1;
            if (uniform) {
              outer: for (; j + h < dv; h++) {
                for (let k = 0; k < w; k++) if (mask[n + k + h * du] !== m) break outer;
              }
            }
            emitQuad(out, m, d, sign, s, U, V, i, j, w, h);
            faces++;
            for (let l = 0; l < h; l++) for (let k = 0; k < w; k++) mask[n + k + l * du] = 0;
            i += w;
            n += w;
          }
        }
      }
    }
  }
  return { opaque: out[0].finish(), transparent: out[1].finish(), faces };
}

function emitQuad(out, m, d, sign, s, U, V, i, j, w, h) {
  const block = m & 0xff;
  const aoBits = (m >> 8) & 0xff;
  const b = out[TRANS[block] ? 1 : 0];
  const plane = sign > 0 ? s + 1 : s;
  const corners = [
    [i, j],
    [i + w, j],
    [i + w, j + h],
    [i, j + h],
  ];
  const nrm = [0, 0, 0];
  nrm[d] = sign;
  const face = d === 1 ? (sign > 0 ? 0 : 2) : 1; // 0 顶 1 侧 2 底
  const tile = tileFor(block, face);
  const base = b.count;
  const aos = [];
  for (let c = 0; c < 4; c++) {
    const p = [0, 0, 0];
    p[d] = plane;
    p[U] = corners[c][0];
    p[V] = corners[c][1];
    b.pos.push(p[0], p[1], p[2]);
    b.nrm.push(nrm[0], nrm[1], nrm[2]);
    const a = AO_CURVE[(aoBits >> (c * 2)) & 3];
    aos.push(a);
    b.col.push(LIN[block * 3] * a, LIN[block * 3 + 1] * a, LIN[block * 3 + 2] * a);
    b.tile.push(tile);
    b.glow.push(GLOW[block]);
  }
  b.count += 4;
  // 三角形绕序：保证法线朝外；按 AO 选对角线，避免渐变方向不对
  const flip = aos[0] + aos[2] < aos[1] + aos[3];
  // cross(eU, eV)：d=0 时 (z,y) -> -x，其余为 +e_d；与法线同向时 0-1-2 是逆时针
  const ccw = (d === 0 ? -1 : 1) === sign;
  const tri = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
  for (let t = 0; t < 6; t += 3) {
    const [a0, a1, a2] = [tri[t], tri[t + 1], tri[t + 2]];
    if (ccw) b.idx.push(base + a0, base + a1, base + a2);
    else b.idx.push(base + a0, base + a2, base + a1);
  }
}

function makeBuilder() {
  return {
    pos: [],
    nrm: [],
    col: [],
    tile: [],
    glow: [],
    idx: [],
    count: 0,
    finish() {
      if (!this.count) return null;
      return {
        position: new Float32Array(this.pos),
        normal: new Float32Array(this.nrm),
        color: new Float32Array(this.col),
        tile: new Float32Array(this.tile),
        glow: new Float32Array(this.glow),
        index: new Uint32Array(this.idx),
      };
    },
  };
}
