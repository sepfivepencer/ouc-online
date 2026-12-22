// 方块体积 -> 细腻网格：用于地标（在模型自己的坐标里做，不受朝向影响，斜放的楼墙面也是直的）和室内。
// - 合并相邻的同类面，棱和内角另外标出来，由着色器磨圆 / 画暗部
// - 玻璃往里缩，露出窗洞侧壁
// - 阶梯状的坡屋顶、穹顶连成连续的斜面
import { TYPE_OF, TYPE_NAMES, TYPE_INFO } from '../engine/palette.js';
import { tileFor, TILE_ID } from '../engine/tiles.js';
import { rgbOf, hexRgb } from './builder.js';

const CLEAR_GLASS = 143;
const INSET = 0.24;
const SOLID = new Uint8Array(256),
  GLASSY = new Uint8Array(256),
  ROOF = new Uint8Array(256),
  GLOW = new Uint8Array(256),
  GROUND = new Uint8Array(256);
for (let i = 1; i < 256; i++) {
  const name = TYPE_NAMES[TYPE_OF[i]];
  if (!name) continue;
  SOLID[i] = i === CLEAR_GLASS || name === 'water' ? 0 : 1;
  GLASSY[i] = (name === 'glass' && i !== CLEAR_GLASS) || name === 'window_lit' ? 1 : 0;
  ROOF[i] = name === 'roof_tile' || name === 'roof_metal' ? 1 : 0;
  GLOW[i] = TYPE_INFO[name].emissive ? 1 : 0;
  GROUND[i] = ['grass', 'paving', 'road'].includes(name) ? 1 : 0;
}
const REVEAL = hexRgb('#cfd3d8'),
  LAWN = hexRgb('#69a548');
const GABLE = new Uint8Array(256).map((_, i) => (['wall', 'stone', 'brick'].includes(TYPE_NAMES[TYPE_OF[i]]) ? 1 : 0));
const NONE = 0,
  CONVEX = 1,
  CONCAVE = 2,
  INNER = 3;

/**
 * @param {{W:number, H:number, D:number, data:Uint8Array}} vol 下标 = (y * D + z) * W + x
 * @param {{opaque:import('./builder.js').MeshBuilder, clear:import('./builder.js').MeshBuilder, ground?:import('./builder.js').MeshBuilder}} out
 * @param {{origin?:[number,number,number], groundLayer?:boolean, roofs?:boolean, recess?:boolean}} [o]
 *   groundLayer：y = 0 是地面层，顶面单独输出到 out.ground，侧面和底面不画
 */
export function meshVolume(vol, out, o = {}) {
  const { W, H, D, data } = vol;
  const [ox, oy, oz] = o.origin ?? [0, 0, 0];
  const recess = o.recess === false ? 0 : INSET;
  const at = (x, y, z) => {
    if (x < 0 || z < 0 || x >= W || z >= D || y >= H) return 0;
    return y < 0 ? 0 : data[(y * D + z) * W + x];
  };
  // 地面层以下、以及模型外面的地面都当作实心，墙脚就有接触暗部
  const solid = (x, y, z) => (y < 0 || (o.groundLayer && y < 1) ? 1 : SOLID[at(x, y, z)]);
  const smooth = o.roofs === false ? null : smoothRoofs(vol, out.opaque, [ox, oy, oz], solid);

  const dims = [W, H, D];
  const pos = [0, 0, 0];
  for (let d = 0; d < 3; d++) {
    // 侧面的 V 轴都是竖直方向
    const U = d === 0 ? 2 : 0,
      V = d === 1 ? 2 : 1;
    const du = dims[U],
      dv = dims[V];
    const mask = new Int32Array(du * dv);
    for (const sign of [1, -1]) {
      for (let s = 0; s < dims[d]; s++) {
        let any = false;
        for (let j = 0, n = 0; j < dv; j++)
          for (let i = 0; i < du; i++, n++) {
            mask[n] = 0;
            pos[d] = s;
            pos[U] = i;
            pos[V] = j;
            const [x, y, z] = pos;
            const a = at(x, y, z);
            if (!a) continue;
            if (o.groundLayer && y === 0 && !(d === 1 && sign > 0)) continue;
            const qx = d === 0 ? sign : 0,
              qy = d === 1 ? sign : 0,
              qz = d === 2 ? sign : 0;
            if (SOLID[a] ? solid(x + qx, y + qy, z + qz) : at(x + qx, y + qy, z + qz)) continue;
            if (
              smooth &&
              !(d === 1 && sign < 0) &&
              smooth[(y * D + z) * W + x] &&
              (d !== 1 || smooth[(y * D + z) * W + x] === 2)
            )
              continue;
            // 四条边：左 右 下 上
            let flags = 0;
            for (let e = 0; e < 4; e++) {
              const k = e & 1 ? 1 : -1;
              const ex = (e < 2 ? U : V) === 0 ? k : 0,
                ey = (e < 2 ? U : V) === 1 ? k : 0,
                ez = (e < 2 ? U : V) === 2 ? k : 0;
              const nb = at(x + ex, y + ey, z + ez);
              let f = NONE;
              if (solid(x + ex + qx, y + ey + qy, z + ez + qz)) f = CONCAVE;
              else if (!SOLID[nb] && !(o.groundLayer && y + ey < 1)) f = CONVEX;
              else if (recess && d !== 1 && GLASSY[a] && !GLASSY[nb]) f = INNER;
              else if (recess && d !== 1 && !GLASSY[a] && GLASSY[nb]) f = CONVEX;
              flags |= f << (e * 2);
            }
            mask[n] = a | (flags << 8) | (1 << 16);
            any = true;
          }
        if (!any) continue;
        // 贪心合并：内部的边必须没有标记，外圈的边标记要一致
        const L = 3 << 8,
          R = 3 << 10,
          B = 3 << 12,
          T = 3 << 14;
        for (let j = 0; j < dv; j++)
          for (let i = 0; i < du;) {
            const n = j * du + i,
              m = mask[n];
            if (!m) {
              i++;
              continue;
            }
            let w = 1;
            while (
              i + w < du &&
              mask[n + w] &&
              !(mask[n + w - 1] & R) &&
              !(mask[n + w] & L) &&
              ((mask[n + w] ^ m) & (0xff | B | T)) === 0
            )
              w++;
            let h = 1;
            grow: for (; j + h < dv; h++)
              for (let k = 0; k < w; k++) {
                const lo = mask[n + k + (h - 1) * du],
                  hi = mask[n + k + h * du];
                if (!hi || lo & T || hi & B || (hi ^ lo) & (0xff | L | R)) break grow;
              }
            const top = mask[n + (h - 1) * du] & T;
            const f = [(m >> 8) & 3, (mask[n + w - 1] >> 10) & 3, (m >> 12) & 3, top >> 14];
            face(out, o, m & 0xff, d, sign, s, U, V, i, j, w, h, f, [ox, oy, oz], recess);
            for (let b = 0; b < h; b++) for (let k = 0; k < w; k++) mask[n + k + b * du] = 0;
            i += w;
          }
      }
    }
  }
}

function face(out, o, block, d, sign, s, U, V, i, j, w, h, f, org, recess) {
  const glassy = GLASSY[block] && d !== 1 && recess;
  let plane = sign > 0 ? s + 1 : s;
  let i0 = i,
    i1 = i + w;
  if (glassy) {
    plane -= sign * recess;
    if (f[0] === CONVEX) i0 += recess; // 转角窗：两面都缩进去，别交叉
    if (f[1] === CONVEX) i1 -= recess;
  }
  const P = (u, v, p = plane) => {
    const r = [0, 0, 0];
    r[d] = p + org[d];
    r[U] = u + org[U];
    r[V] = v + org[V];
    return r;
  };
  const ground = o.groundLayer && d === 1 && sign > 0 && s === 0;
  const b = ground ? out.ground : SOLID[block] ? out.opaque : out.clear;
  const rgb = ground && TYPE_NAMES[TYPE_OF[block]] === 'grass' ? LAWN : rgbOf(block);
  const tile = tileFor(block, d === 1 ? (sign > 0 ? 0 : 2) : 1);
  // 从外面看，U 正方向朝左时要左右对调
  const rev = d === 0 ? sign > 0 : d === 2 ? sign < 0 : sign > 0;
  const occ = f.map((k) => (k === CONCAVE || k === INNER ? 1 : 0)),
    bev = f.map((k) => (k === CONVEX && !glassy ? 1 : 0));
  const o4 = ground ? { uv: null } : { bev, occ, glow: GLOW[block] };
  const [a, c] = rev ? [i1, i0] : [i0, i1];
  if (rev) {
    [occ[0], occ[1]] = [occ[1], occ[0]];
    [bev[0], bev[1]] = [bev[1], bev[0]];
  }
  const uv = [
    [a, j],
    [c, j],
    [c, j + h],
    [a, j + h],
  ].map(([u, v]) => (rev ? [-u, v] : [u, v]));
  b.quad(P(a, j), P(c, j), P(c, j + h), P(a, j + h), rgb, tile, { ...o4, uv });
  if (!glassy) return;
  // 窗洞侧壁
  const wall = sign > 0 ? s + 1 : s;
  const e = { bev: [0, 0, 0, 0], occ: [0, 1, 0, 0] };
  const side = (u, flip) => {
    // 竖直侧壁
    const lo = [P(u, j, wall), P(u, j, plane), P(u, j + h, plane), P(u, j + h, wall)];
    out.opaque.quad(
      ...(flip ? [lo[1], lo[0], lo[3], lo[2]] : lo),
      REVEAL,
      TILE_ID.plaster,
      flip ? { occ: [1, 0, 0, 0] } : e,
    );
  };
  if (f[0] === INNER) side(i0, rev);
  if (f[1] === INNER) side(i1, !rev);
  const flat = (v, up) => {
    // 窗台和窗洞顶
    const q = [P(a, v, wall), P(c, v, wall), P(c, v, plane), P(a, v, plane)];
    out.opaque.quad(
      ...(up ? q : [q[3], q[2], q[1], q[0]]),
      REVEAL,
      TILE_ID.plaster,
      up ? { occ: [0, 0, 0, 1] } : { occ: [0, 0, 1, 0] },
    );
  };
  if (f[2] === INNER) flat(j, true);
  if (f[3] === INNER) flat(j + h, false);
}

/**
 * 把阶梯状屋顶连成斜面：每列最上面的屋顶方块是一个节点，高差不大的相邻节点共用角点，
 * 角点高度取平均后再做几轮有约束的平滑（偏离原来不超过半格，外形不走样）。
 * @returns {Uint8Array|null} 1 = 侧面已经由斜面代替，2 = 顶面也代替了
 */
function smoothRoofs(vol, out, org, solid) {
  const { W, H, D, data } = vol;
  const done = new Uint8Array(W * H * D);
  const nodes = [];
  const byCol = new Map();
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      for (let y = 1; y < H; y++) {
        const v = data[(y * D + z) * W + x];
        if (!v || !(ROOF[v] || GABLE[v]) || solid(x, y + 1, z)) continue;
        const n = { x, y, z, v, roof: ROOF[v], nb: [null, null, null, null], i: nodes.length };
        nodes.push(n);
        const k = z * W + x;
        if (!byCol.has(k)) byCol.set(k, []);
        byCol.get(k).push(n);
      }
  if (!nodes.length) return null;
  const DIR = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const n of nodes)
    DIR.forEach(([dx, dz], e) => {
      if (n.x + dx < 0 || n.x + dx >= W || n.z + dz < 0 || n.z + dz >= D) return;
      let best = null;
      for (const m of byCol.get((n.z + dz) * W + n.x + dx) ?? []) {
        const g = Math.abs(m.y - n.y);
        if (g <= (n.roof ? 3 : 2) && TYPE_OF[m.v] === TYPE_OF[n.v] && (!best || g < Math.abs(best.y - n.y))) best = m;
      }
      n.nb[e] = best;
    });
  // 只认相互最近的邻居
  for (const n of nodes) for (let e = 0; e < 4; e++) if (n.nb[e] && n.nb[e].nb[e ^ 1] !== n) n.nb[e] = null;
  // 连通片：高差不到 2 格的平屋顶不处理
  const comp = new Int32Array(nodes.length).fill(-1);
  const comps = [];
  for (const n of nodes) {
    if (comp[n.i] >= 0) continue;
    const c = { lo: n.y, hi: n.y, size: 0, steps: 0, wide: 0 };
    const stack = [n];
    comp[n.i] = comps.length;
    while (stack.length) {
      const a = stack.pop();
      c.lo = Math.min(c.lo, a.y);
      c.hi = Math.max(c.hi, a.y);
      c.size++;
      if ((a.nb[0]?.y === a.y && a.nb[1]?.y === a.y) || (a.nb[2]?.y === a.y && a.nb[3]?.y === a.y)) c.wide++;
      for (const b of a.nb) {
        if (!b) continue;
        if (b.y !== a.y) c.steps++;
        if (comp[b.i] < 0) {
          comp[b.i] = comps.length;
          stack.push(b);
        }
      }
    }
    // 山墙顶（一两格厚、一路升高的窄条）也连成斜线；宽的是真台阶，保留
    c.on = n.roof
      ? c.hi - c.lo >= 2 && c.steps > c.size * 0.12
      : c.hi - c.lo >= 3 && c.size <= 90 && c.steps >= c.size * 0.5 && c.wide <= c.size * 0.34;
    comps.push(c);
  }
  const live = nodes.filter((n) => comps[comp[n.i]].on);
  if (!live.length) return null;

  // 角点合并。角点顺序：0 (0,0) 1 (1,0) 2 (1,1) 3 (0,1)
  const parent = new Int32Array(nodes.length * 4).map((_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const join = (a, b) => {
    parent[find(a)] = find(b);
  };
  const SHARE = [
    [
      [1, 0],
      [2, 3],
    ],
    [
      [0, 1],
      [3, 2],
    ],
    [
      [3, 0],
      [2, 1],
    ],
    [
      [0, 3],
      [1, 2],
    ],
  ]; // 每个方向共用的两个角（自己的, 对方的）
  for (const n of live)
    n.nb.forEach((m, e) => {
      if (m) for (const [a, b] of SHARE[e]) join(n.i * 4 + a, m.i * 4 + b);
    });
  const pts = new Map();
  for (const n of live)
    for (let c = 0; c < 4; c++) {
      const k = find(n.i * 4 + c);
      let p = pts.get(k);
      if (!p)
        pts.set(
          k,
          (p = {
            x: n.x + (c === 1 || c === 2 ? 1 : 0),
            z: n.z + (c > 1 ? 1 : 0),
            sum: 0,
            n: 0,
            lo: Infinity,
            near: new Set(),
            rim: new Set(),
            nx: 0,
            ny: 0,
            nz: 0,
          }),
        );
      p.sum += n.y + 1;
      p.n++;
    }
  for (const p of pts.values()) {
    p.h0 = p.h = p.sum / p.n;
  }
  const CORNERS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (const n of live) {
    n.p = CORNERS.map((_, c) => pts.get(find(n.i * 4 + c)));
    const EDGE = [
      [1, 2],
      [0, 3],
      [3, 2],
      [0, 1],
    ];
    n.nb.forEach((m, e) => {
      const [a, b] = EDGE[e];
      n.p[a].near.add(n.p[b]);
      n.p[b].near.add(n.p[a]);
      if (!m) {
        n.p[a].rim.add(n.p[b]);
        n.p[b].rim.add(n.p[a]);
      } // 屋檐边线只和边线上的点平滑
    });
  }
  const all = [...pts.values()];
  for (let it = 0; it < 14; it++) {
    for (const p of all) {
      const list = p.rim.size ? p.rim : p.near;
      let s = 0;
      for (const q of list) s += q.h;
      const t = s / list.size;
      p.next = Math.max(p.h0 - 0.55, Math.min(p.h0 + 0.55, p.h + (t - p.h) * 0.6));
    }
    for (const p of all) p.h = p.next;
  }
  // 瓦的行数：每个角点到屋檐的水平距离（屋檐 = 边线上高度不变、里面更高的点）
  for (const p of all) p.v = Infinity;
  let front = all.filter(
    (p) =>
      p.rim.size && [...p.rim].every((q) => Math.abs(q.h - p.h) < 0.3) && [...p.near].some((q) => q.h > p.h + 0.12),
  );
  for (const p of front) p.v = 0;
  while (front.length) {
    const next = [];
    for (const p of front)
      for (const q of p.near)
        if (q.v > p.v + 1) {
          q.v = p.v + 1;
          next.push(q);
        }
    front = next;
  }
  // 顶点法线
  const V = (p) => [p.x + org[0], p.h + org[1], p.z + org[2]];
  for (const n of live) {
    const [a, b, c, d] = n.p;
    const nx = -(b.h - a.h + (c.h - d.h)) / 2,
      nz = -(d.h - a.h + (c.h - b.h)) / 2,
      l = Math.hypot(nx, 1, nz);
    n.n = [nx / l, 1 / l, nz / l];
    for (const p of n.p) {
      p.nx += n.n[0];
      p.ny += n.n[1];
      p.nz += n.n[2];
    }
  }
  const N = (p, n) => {
    // 屋脊两侧夹角大时保留棱线
    const l = Math.hypot(p.nx, p.ny, p.nz),
      v = [p.nx / l, p.ny / l, p.nz / l];
    return v[0] * n.n[0] + v[1] * n.n[1] + v[2] * n.n[2] > 0.93 ? v : n.n;
  };
  for (const n of live) {
    const [a, b, c, d] = n.p;
    const rgb = rgbOf(n.v),
      tile = tileFor(n.v, 0);
    // 朝上：a(0,0) d(0,1) c(1,1) b(1,0)
    const alongX = Math.abs(a.v - d.v) + Math.abs(b.v - c.v) >= Math.abs(a.v - b.v) + Math.abs(d.v - c.v);
    const uv = (p) => [alongX ? p.x : p.z, Number.isFinite(p.v) ? p.v * 1.18 : alongX ? p.z : p.x];
    out.quad(V(d), V(c), V(b), V(a), rgb, tile, {
      normals: [N(d, n), N(c, n), N(b, n), N(a, n)],
      uv: [uv(d), uv(c), uv(b), uv(a)],
    });
    let y = n.y;
    done[(y * D + n.z) * W + n.x] = 2;
    while (
      y - 1 > 0 &&
      (n.roof ? ROOF[data[((y - 1) * D + n.z) * W + n.x]] : n.y - y < 3 && GABLE[data[((y - 1) * D + n.z) * W + n.x]])
    ) {
      y--;
      done[(y * D + n.z) * W + n.x] ||= 1;
    }
    // 没有相连的一侧：从斜面边缘垂到屋顶方块底部
    const S = [
      [c, b, 1, 0],
      [a, d, -1, 0],
      [d, c, 0, 1],
      [b, a, 0, -1],
    ];
    n.nb.forEach((m, e) => {
      if (m) return;
      const [p, q, dx, dz] = S[e];
      if (solid(n.x + dx, n.y, n.z + dz)) return;
      let y0 = n.y;
      while (y0 - 1 >= y && !solid(n.x + dx, y0 - 1, n.z + dz)) y0--;
      out.quad(
        [p.x + org[0], y0 + org[1], p.z + org[2]],
        [q.x + org[0], y0 + org[1], q.z + org[2]],
        V(q),
        V(p),
        rgb.map((k) => k * (n.roof ? 0.78 : 1)),
        n.roof ? TILE_ID.plaster : tile,
        {
          bev: [0, 0, n.roof ? 1 : 0, 1],
          uv: [
            [p.x + p.z, y0],
            [q.x + q.z, y0],
            [q.x + q.z, q.h],
            [p.x + p.z, p.h],
          ],
        },
      );
    });
  }
  return done;
}
