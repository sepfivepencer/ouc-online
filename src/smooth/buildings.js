// OSM 建筑轮廓 -> 平滑模型：墙面沿真实轮廓立起来（斜墙、弧墙都是直的 / 顺的，没有台阶），
// 加勒脚、檐口、女儿墙、真正的坡屋顶、屋顶设备、入口雨棚。层高、楼高、门的位置和方块世界一致，碰撞和室内照常可用。
import { BUILDING_STYLE, chooseRoof, ridgeAxis } from '../engine/voxelize.js';
import { TYPE_OF, TYPE_NAMES, nearestColour } from '../engine/palette.js';
import { hashString, mulberry32 } from '../engine/rng.js';
import { polygonArea } from '../data/geometry.js';
import { TILE_ID, rgbOf, hexRgb } from './builder.js';
import {
  cleanRing,
  edgesOf,
  offsetRing,
  triangulate,
  clipHalf,
  isConvex,
  inRing,
  ringDistance,
  signedArea,
} from './polygon.js';
import { FACADE, FACADE_STYLE, WALL_PATTERN } from './facade.js';

const TRIM = hexRgb('#e9e4d8'),
  COPING = hexRgb('#d9d6cd'),
  DARK = hexRgb('#3a4048'),
  STEEL = hexRgb('#aeb6bd');
const DECK = hexRgb('#a9a79f'),
  GLASS = hexRgb('#4a86a8'),
  DOOR = hexRgb('#7a4a2c'),
  SOLAR = hexRgb('#1d3a66'),
  TANK = hexRgb('#d7dde2');
const mul = (c, k) => c.map((v) => v * k);
/** 调色板原色偏暗偏艳，提亮一点更接近粉刷 / 手绘的墙面 */
const lift = (c) => {
  const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return c.map((v) => Math.min(0.86, (v * 0.86 + l * 0.14) * 1.12 + 0.02));
};

/** 相邻两条边转角小于约 25° 的连成一段弧墙，窗户沿弧排布，法线也平滑 */
export function wallRuns(edges) {
  const n = edges.length;
  const soft = edges.map((e, i) => {
    const p = edges[(i + n - 1) % n];
    return p.dx * e.dx + p.dz * e.dz > 0.9;
  }); // 起点处是否平滑
  let start = soft.findIndex((s) => !s);
  if (start < 0) start = 0; // 整圈都是弧（圆形建筑）
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (k === 0 || !soft[i]) runs.push({ edges: [], length: 0 });
    const r = runs[runs.length - 1];
    r.edges.push(i);
    r.length += edges[i].l;
  }
  return runs;
}

/**
 * 沿轮廓的线脚：从 r 向外伸出 outD，向内收 inD，高 y0 -> y1
 * @param {{under?:boolean, top?:boolean, inner?:boolean, occ?:number}} [o]
 */
function ringBand(b, ring, y0, y1, outD, inD, rgb, tile, o = {}) {
  const A = offsetRing(ring, outD),
    I = offsetRing(ring, -inD);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const P = (r, k, y) => [r[k][0], y, r[k][1]];
    b.quad(P(A, j, y0), P(A, i, y0), P(A, i, y1), P(A, j, y1), rgb, tile, {
      bev: [1, 1, o.occ ? 0 : 1, 1],
      occ: [0, 0, o.occ ?? 0, 0],
    });
    if (o.top !== false)
      b.quad(P(A, j, y1), P(A, i, y1), P(I, i, y1), P(I, j, y1), rgb, tile, {
        bev: [0, 0, 1, o.inner ? 1 : 0],
        occ: [0, 0, 0, o.inner ? 0 : 1],
      });
    if (o.inner)
      b.quad(P(I, i, y0), P(I, j, y0), P(I, j, y1), P(I, i, y1), rgb, tile, { bev: [0, 0, 0, 1], occ: [1, 1, 1, 0] });
    if (o.under)
      b.quad(P(I, j, y0), P(I, i, y0), P(A, i, y0), P(A, j, y0), mul(rgb, 0.7), tile, {
        bev: [0, 0, 0, 1],
        occ: [0, 0, 1, 0],
      });
  }
}

function polyTop(b, ring, holes, y, rgb, tile, occRing = null) {
  for (const t of triangulate(ring, holes)) {
    b.tri(...t.map((p) => [p[0], y, p[1]]), rgb, tile, { uv: t });
  }
  // 女儿墙脚下的暗部：一圈窄条
  if (occRing) ringShade(b, ring, y + 0.012, rgb, tile);
}
function ringShade(b, ring, y, rgb, tile) {
  const I = offsetRing(ring, -1.1);
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const P = (r, k) => [r[k][0], y, r[k][1]];
    const uv = [ring[j], ring[i], I[i], I[j]];
    b.quad(P(ring, j), P(ring, i), P(I, i), P(I, j), rgb, tile, { occ: [0, 0, 1, 0], uv });
  }
}

/**
 * @param {import('./builder.js').MeshBuilder} b
 * @param {object} bd campus.json 的建筑
 * @param {object} cfg @param {number} seed 和方块世界用同一个种子，颜色才一致
 * @param {{simple?:boolean}} [opts] simple：远处的房子，省掉勒脚、檐口、屋顶设备和入口
 */
export function buildBuilding(b, bd, cfg, seed, { simple: plain = false } = {}) {
  const s = cfg.voxelSize;
  const ring = cleanRing(bd.footprint.map(([x, z]) => [x / s, z / s]));
  if (ring.length < 3 || Math.abs(signedArea(ring)) < 3) return false;
  const holes = (bd.holes ?? [])
    .map((h) => cleanRing(h.map(([x, z]) => [x / s, z / s])))
    .filter((h) => h.length >= 3 && signedArea(h) > 2);

  // ---- 和 voxelizeBuilding 相同的层高、颜色 ----
  const heightBlocks = Math.max(2, Math.round(bd.height / s));
  const sto = Math.max(cfg.storeyMin, Math.min(cfg.storeyMax, Math.round(heightBlocks / bd.levels)));
  const levels = Math.max(1, bd.levels);
  const y0 = 1 + Math.round((bd.minHeight || 0) / s),
    y1 = y0 + Math.max(sto, levels * sto);
  const base = BUILDING_STYLE[bd.kind] || BUILDING_STYLE.other;
  const bseed = hashString(bd.id) ^ seed;
  const wallIdx = bd.wallColour
    ? nearestColour(bd.wallColour, ['wall', 'brick', 'stone', 'paving', 'wood', 'decor'])
    : base.wall[bseed & 1];
  const roofIdx = bd.roofColour
    ? nearestColour(bd.roofColour, ['roof_tile', 'roof_metal', 'brick', 'stone', 'wood', 'metal', 'decor'])
    : base.roof;
  const rng = mulberry32(bseed ^ 0x51ab);
  const wallType = TYPE_NAMES[TYPE_OF[wallIdx]];
  const pattern =
    wallType === 'brick'
      ? WALL_PATTERN.brick
      : wallType === 'stone' || wallType === 'paving'
        ? WALL_PATTERN.stone
        : WALL_PATTERN.plaster;
  const patternTile = [TILE_ID.plaster, TILE_ID.brick, TILE_ID.stone][pattern];
  const wall = mul(lift(rgbOf(wallIdx)), 0.94 + rng() * 0.12);
  const baseRgb = mul(lift(rgbOf(base.base)), 0.72);
  const trim = pattern === WALL_PATTERN.brick ? TRIM : mul(lift(rgbOf(base.trim)), 1.05);
  const fs = FACADE_STYLE[bd.kind] ?? FACADE_STYLE.other;
  const area = polygonArea(bd.footprint) / (s * s);
  let roof = chooseRoof(bd, polygonArea(bd.footprint));
  const grounded = y0 === 1;

  // ---- 墙 ----
  const walls = (r, isHole) => {
    const edges = edgesOf(r);
    const n = edges.length;
    for (const run of wallRuns(edges)) {
      const margin = Math.min(0.55, run.length * 0.12);
      const usable = run.length - margin * 2;
      const bays = run.length < 2.6 ? 0 : Math.min(255, Math.max(1, Math.round(usable / fs.bay)));
      const bay = bays ? Math.min(7.9, usable / bays) : 3;
      const closed = run.edges.length === n && n > 6;
      let dist = 0;
      run.edges.forEach((i, k) => {
        const e = edges[i],
          out = isHole ? -1 : 1;
        const nrm = (idxs) => {
          let x = 0,
            z = 0;
          for (const q of idxs) {
            x += edges[q].nx * out;
            z += edges[q].nz * out;
          }
          const l = Math.hypot(x, z);
          return [x / l, 0, z / l];
        };
        const prev = k > 0 || closed ? (i + n - 1) % n : i,
          next = k < run.edges.length - 1 || closed ? (i + 1) % n : i;
        const na = nrm([i, prev]),
          nb = nrm([i, next]);
        // 外墙从外面看，左边是 b 点；天井的墙反过来
        const [L, R, nl, nr] = isHole ? [e.a, e.b, na, nb] : [e.b, e.a, nb, na];
        const dl = isHole ? dist : run.length - dist - e.l,
          dr = isHole ? dist + e.l : run.length - dist;
        const q = (d) => (d - margin) / bay;
        const uv = [
          [q(dl), 0],
          [q(dr), 0],
          [q(dr), levels],
          [q(dl), levels],
        ];
        const start = b.count;
        b.quad(
          [L[0], y0, L[1]],
          [R[0], y0, R[1]],
          [R[0], y1, R[1]],
          [L[0], y1, L[1]],
          wall,
          bays ? FACADE + fs.id * 4 + pattern : patternTile,
          {
            uv: bays
              ? uv
              : [
                  [dl, y0],
                  [dr, y0],
                  [dr, y1],
                  [dl, y1],
                ],
            normals: [nl, nr, nr, nl],
            fac: [Math.round(bay * 32), Math.min(255, sto * 32), bseed & 255, bays],
            occ: [0, 0, grounded ? 1 : 0, 0],
          },
        );
        // 左右边距按整段墙算，弧墙中间的接缝不会被当成棱
        const edgeL = !closed,
          D = [
            [dl, run.length - dl],
            [dr, run.length - dr],
            [dr, run.length - dr],
            [dl, run.length - dl],
          ];
        if (edgeL)
          for (let v = 0; v < 4; v++)
            for (let g = 0; g < 2; g++) b.a.bev[(start + v) * 4 + g] = Math.min(400, D[v][g]) * 64;
        dist += e.l;
      });
    }
  };
  walls(ring, false);
  for (const h of holes) walls(h, true);

  // ---- 勒脚和檐口 ----
  if (grounded && !plain) ringBand(b, ring, y0, y0 + 0.55, 0.12, 0, baseRgb, TILE_ID.stone, { occ: 1 });
  const flatTiles = [TILE_ID.paving, TILE_ID.plaster_top];

  // ---- 屋顶 ----
  const simple = ring.length <= 14;
  if (roof !== 'flat' && !['dome', 'cone', 'onion'].includes(roof) && !(simple && (isConvex(ring) || rectCover(ring))))
    roof = 'flat';
  if (roof === 'flat') {
    if (!plain) ringBand(b, ring, y1 - 0.42, y1 + 0.05, 0.34, 0, trim, TILE_ID.plaster, { under: true });
    ringBand(b, ring, y1 + 0.05, y1 + 0.85, 0, 0.32, wall, patternTile, { inner: true, top: false });
    if (!plain)
      ringBand(b, ring, y1 + 0.85, y1 + 1.03, 0.1, 0.42, COPING, TILE_ID.plaster, { inner: true, under: true });
    for (const h of holes) {
      const back = h.slice().reverse();
      holeParapet(b, back, y1, wall, patternTile);
    }
    const deck = area > 500 && rng() < 0.25 ? hexRgb('#a3aa98') : DECK;
    polyTop(
      b,
      offsetRing(ring, -0.3),
      holes,
      y1 + 0.02,
      mul(deck, 0.9 + rng() * 0.2),
      flatTiles[rng() < 0.5 ? 0 : 1],
      !plain,
    );
    if (!plain) rooftop(b, ring, holes, y1 + 0.02, rng, bd.kind, wall, patternTile, area);
  } else {
    const rr = lift(rgbOf(roofIdx)),
      rt = TYPE_NAMES[TYPE_OF[roofIdx]] === 'roof_metal' ? TILE_ID.roof_metal : TILE_ID.roof_tile;
    slopedRoof(b, { bd, ring, holes, roof, y: y1, rgb: rr, tile: rt, wall, patternTile, trim, cfg, s });
  }

  // ---- 入口 ----
  if (grounded && !plain) entrance(b, ring, y0, sto, bd, trim, area, bseed);
  return true;
}

function holeParapet(b, ring, y1, wall, tile) {
  // 天井一圈矮墙：ring 已经反向，外法线朝向天井内部
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i],
      c = ring[(i + 1) % n];
    b.quad([c[0], y1, c[1]], [a[0], y1, a[1]], [a[0], y1 + 0.8, a[1]], [c[0], y1 + 0.8, c[1]], wall, tile, {
      bev: [1, 1, 0, 1],
    });
    b.quad([a[0], y1, a[1]], [c[0], y1, c[1]], [c[0], y1 + 0.8, c[1]], [a[0], y1 + 0.8, a[1]], wall, tile, {
      bev: [1, 1, 0, 1],
      occ: [0, 0, 1, 0],
    });
  }
}

/** 平屋顶上的设备：楼梯间、空调外机、通风管、宿舍的太阳能和水箱 */
function rooftop(b, ring, holes, y, rng, kind, wall, tile, area) {
  const xs = ring.map((p) => p[0]),
    zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    z0 = Math.min(...zs),
    z1 = Math.max(...zs);
  // 沿最长边摆，和楼平行
  const e = edgesOf(ring).reduce((a, c) => (c.l > a.l ? c : a));
  const rot = Math.atan2(-e.dz, e.dx);
  const taken = [];
  const spot = (r, tries = 14) => {
    for (let t = 0; t < tries; t++) {
      const x = x0 + rng() * (x1 - x0),
        z = z0 + rng() * (z1 - z0);
      if (!inRing(ring, x, z) || ringDistance(ring, x, z) < r + 0.9) continue;
      if (holes.some((h) => inRing(h, x, z) || ringDistance(h, x, z) < r + 0.6)) continue;
      if (taken.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2] + r + 0.4)) continue;
      taken.push([x, z, r]);
      return [x, y, z];
    }
    return null;
  };
  if (area > 260) {
    const p = spot(2.8, 30);
    if (p) {
      b.box(p, [4.4, 2.7, 3.2], wall, tile, { rot, grounded: true });
      b.box([p[0], p[1] + 2.7, p[2]], [4.9, 0.22, 3.7], COPING, TILE_ID.plaster, { rot });
      const f = [Math.sin(rot), Math.cos(rot)];
      b.box([p[0] + f[0] * 1.6, p[1], p[2] + f[1] * 1.6], [1.1, 2.1, 0.14], DARK, TILE_ID.metal, {
        rot,
        grounded: true,
      });
    }
  }
  const units = Math.min(9, Math.floor(area / 170));
  for (let i = 0; i < units; i++) {
    const p = spot(1.1);
    if (!p) continue;
    b.box(p, [1.7, 0.16, 1.2], DARK, TILE_ID.metal, { rot, grounded: true });
    b.box([p[0], p[1] + 0.16, p[2]], [1.5, 1.05, 1.0], STEEL, TILE_ID.metal, { rot });
    b.cylinder([p[0], p[1] + 1.21, p[2]], 0.36, 0.36, 0.1, DARK, TILE_ID.metal, { sides: 8 });
  }
  if (kind === 'dormitory' || kind === 'residential') {
    for (let i = 0; i < Math.min(10, area / 90); i++) {
      const p = spot(1.2);
      if (!p) continue;
      b.box([p[0], p[1] + 0.7, p[2]], [1.9, 0.08, 1.3], SOLAR, TILE_ID.glass, { rot });
      b.cylinder([p[0], p[1], p[2]], 0.09, 0.09, 0.72, STEEL, TILE_ID.metal, { sides: 5, cap: false });
    }
    const t = area > 200 && spot(1.4);
    if (t) {
      b.cylinder(t, 1.15, 1.15, 1.9, TANK, TILE_ID.metal, { sides: 12 });
      b.cylinder([t[0], t[1] + 1.9, t[2]], 1.2, 0.2, 0.45, TANK, TILE_ID.metal, { sides: 12 });
    }
  }
  if (kind === 'sports' || kind === 'library' || kind === 'canteen')
    for (let i = 0; i < Math.min(6, area / 300); i++) {
      const p = spot(1.8);
      if (p) {
        b.box(p, [3.2, 0.5, 1.6], TRIM, TILE_ID.plaster, { rot, grounded: true });
        b.box([p[0], p[1] + 0.5, p[2]], [2.9, 0.22, 1.3], GLASS, TILE_ID.glass, { rot });
      }
    }
}

/** 入口在最南面那段墙的中间（和方块世界的门同一处） */
function entrance(b, ring, y0, sto, bd, trim, area, seed) {
  const edges = edgesOf(ring);
  const south = Math.max(...ring.map((p) => p[1]));
  let best = null,
    score = -Infinity;
  for (const e of edges) {
    if (e.l < 2.4 || e.nz < 0.35) continue; // 朝南
    const v = -(south - (e.a[1] + e.b[1]) / 2) + Math.min(e.l, 20) * 0.35 + e.nz * 4;
    if (v > score) {
      score = v;
      best = e;
    }
  }
  best ??= edges.reduce((a, c) => (c.l > a.l ? c : a));
  const big = area > 400 && best.l > 9;
  const w = Math.min(best.l - 0.6, big ? 4.6 : 2),
    h = Math.min(sto - 0.5, big ? 2.9 : 2.4);
  if (w < 1.1) return;
  const mx = (best.a[0] + best.b[0]) / 2,
    mz = (best.a[1] + best.b[1]) / 2,
    rot = Math.atan2(best.nx, best.nz);
  const at = (o, y, along = 0) => [mx + best.nx * o + best.dx * along, y, mz + best.nz * o + best.dz * along];
  const D = 0.36;
  // 门框：两根门柱、门楣，中间是缩进去的门
  for (const k of [-1, 1])
    b.box(at(D / 2, y0, k * (w / 2 + 0.16)), [0.34, h, D + 0.1], trim, TILE_ID.plaster, { rot, grounded: true });
  b.box(at(D / 2, y0 + h), [w + 0.8, 0.36, D + 0.16], trim, TILE_ID.plaster, { rot });
  const n = Math.max(2, Math.round(w / 1.1) & ~1);
  for (let i = 0; i < n; i++) {
    const c = ((i + 0.5) / n - 0.5) * w;
    b.box(at(0.1, y0, c), [w / n - 0.03, h, 0.12], big ? GLASS : DOOR, big ? TILE_ID.glass : TILE_ID.wood, {
      rot,
      grounded: true,
    });
    b.box(
      at(0.2, y0 + h * 0.36, c + (i % 2 ? -1 : 1) * (w / n) * 0.32),
      [0.06, 0.5, 0.08],
      big ? STEEL : TRIM,
      TILE_ID.metal,
      { rot },
    );
  }
  // 台阶（只有一级，不影响走路）和雨棚
  b.box(at(0.75, y0 - 0.02), [w + 1.6, 0.13, 1.5], COPING, TILE_ID.stone, { rot, grounded: true });
  if (big) {
    b.box(at(1.25, y0 + h + 0.36), [w + 2.6, 0.3, 2.6], (seed >> 5) % 3 ? COPING : hexRgb('#b4553a'), TILE_ID.plaster, {
      rot,
    });
    for (const k of [-1, 1])
      b.cylinder(at(2.2, y0, k * (w / 2 + 0.9)), 0.15, 0.15, h + 0.36, STEEL, TILE_ID.metal, { sides: 8, cap: false });
  } else b.box(at(0.6, y0 + h + 0.3), [w + 0.9, 0.16, 1.2], hexRgb('#b4553a'), TILE_ID.plaster, { rot });
}

/**
 * 轮廓能不能用几个和最长边平行的矩形拼出来（L、T、U 形的房子）。返回矩形列表（局部坐标）和朝向。
 * 每个矩形各盖一个坡屋顶，互相穿插的部分由深度缓冲取高的那个，正好就是真实的组合屋面。
 */
export function rectCover(ring) {
  const e = edgesOf(ring).reduce((a, c) => (c.l > a.l ? c : a));
  const c = e.dx,
    s = e.dz;
  const loc = ring.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
  // 每条边都要和坐标轴基本平行
  for (let i = 0; i < loc.length; i++) {
    const a = loc[i],
      b = loc[(i + 1) % loc.length];
    if (Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 0.22 * Math.hypot(a[0] - b[0], a[1] - b[1]) + 0.3)
      return null;
  }
  const uniq = (v) => v.sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 0.6);
  const X = uniq(loc.map((p) => p[0])),
    Z = uniq(loc.map((p) => p[1]));
  if (X.length > 9 || Z.length > 9) return null;
  const inside = (i, j) => inRing(loc, (X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2);
  const rects = [];
  for (let i0 = 0; i0 < X.length - 1; i0++)
    for (let j0 = 0; j0 < Z.length - 1; j0++)
      for (let i1 = i0; i1 < X.length - 1; i1++)
        for (let j1 = j0; j1 < Z.length - 1; j1++) {
          let ok = true;
          for (let i = i0; i <= i1 && ok; i++)
            for (let j = j0; j <= j1; j++)
              if (!inside(i, j)) {
                ok = false;
                break;
              }
          if (ok) rects.push([X[i0], Z[j0], X[i1 + 1], Z[j1 + 1]]);
        }
  const max = rects.filter(
    (r) => !rects.some((q) => q !== r && q[0] <= r[0] && q[1] <= r[1] && q[2] >= r[2] && q[3] >= r[3]),
  );
  if (!max.length || max.length > 8) return null;
  const back = ([x, z]) => [x * c - z * s, x * s + z * c];
  return max.map((r) =>
    [
      [r[0], r[1]],
      [r[2], r[1]],
      [r[2], r[3]],
      [r[0], r[3]],
    ].map(back),
  );
}

/** 坡屋顶。每个面单独一块平面，屋檐挑出，檐口有厚度，屋脊加脊瓦 */
function slopedRoof(b, p) {
  const { bd, ring, roof, y, cfg, s, rgb, tile, trim, wall, patternTile } = p;
  if (roof === 'dome' || roof === 'onion' || roof === 'cone') {
    roundRoof(b, p);
    return;
  }
  const parts = isConvex(ring) ? [ring] : rectCover(ring);
  const EAVE = 0.55,
    THICK = 0.26;
  for (const base of parts) {
    const e = edgesOf(base);
    const xs = base.map((q) => q[0]),
      zs = base.map((q) => q[1]);
    const w = Math.max(...xs) - Math.min(...xs),
      h = Math.max(...zs) - Math.min(...zs);
    // 屋脊方向取和指定轴最接近的边
    const alongX = ridgeAxis(bd, w, h);
    let ax = e.reduce((a, c) => (c.l > a.l ? c : a));
    if (bd.roofDirection != null || bd.roofAcross)
      ax = e.reduce((a, c) => ((alongX ? Math.abs(c.dx) > Math.abs(a.dx) : Math.abs(c.dz) > Math.abs(a.dz)) ? c : a));
    const outline = offsetRing(base, EAVE);
    const oe = edgesOf(outline);
    // 每条边一个坡面：到这条边的距离 × 坡度
    const inner = Math.max(
      1,
      Math.min(...e.map((k) => Math.max(...base.map((q) => (k.a[0] - q[0]) * k.nx + (k.a[1] - q[1]) * k.nz)))) / 2,
    );
    const rise = bd.roofHeight
      ? bd.roofHeight / s
      : Math.min(inner * (roof === 'gambrel' || roof === 'mansard' ? 0.9 : 0.62), cfg.maxRoofRise);
    const k = rise / inner;
    const planes = oe.map((c) => ({ ...c, k }));
    let use = planes;
    if (roof === 'gabled' || roof === 'round' || roof === 'gambrel')
      use = planes.filter((c) => Math.abs(c.dx * ax.dx + c.dz * ax.dz) > 0.7);
    if (roof === 'skillion') {
      const dir = bd.roofDirection != null ? (bd.roofDirection * Math.PI) / 180 : null;
      const want = dir != null ? [Math.sin(dir), -Math.cos(dir)] : [ax.nx, ax.nz];
      use = [planes.reduce((a, c) => (c.nx * want[0] + c.nz * want[1] > a.nx * want[0] + a.nz * want[1] ? c : a))];
      use[0] = { ...use[0], k: (bd.roofHeight ? bd.roofHeight / s : 2.5) / (inner * 2) };
    }
    if (!use.length) use = planes;
    const H = (c, q) => ((c.a[0] - q[0]) * c.nx + (c.a[1] - q[1]) * c.nz) * c.k;
    const hAt = (q) => Math.min(...use.map((c) => H(c, q)));
    const yb = y - 0.1;
    use.forEach((c, i) => {
      let f = outline;
      // 只留“离这条边最近”的部分：和其他坡面两两求分界线
      use.forEach((d, j) => {
        if (i === j || !f.length) return;
        const nx = -c.nx * c.k + d.nx * d.k,
          nz = -c.nz * c.k + d.nz * d.k;
        const dd = -(c.a[0] * c.nx + c.a[1] * c.nz) * c.k + (d.a[0] * d.nx + d.a[1] * d.nz) * d.k;
        f = clipHalf(f, nx, nz, dd);
      });
      if (f.length < 3) return;
      const uv = (q) => [q[0] * c.dx + q[1] * c.dz, H(c, q) * Math.hypot(1, 1 / c.k)];
      for (const t of triangulate(f)) {
        // 到檐口和分界线的距离：磨圆屋脊和戗脊
        const bevd = t.map((q) => {
          const second = Math.min(...use.map((d, j) => (j === i ? Infinity : (H(d, q) - H(c, q)) / c.k)));
          return [Number.isFinite(second) ? Math.max(0, second) : 400, 400, Math.max(0, H(c, q) / c.k), 400];
        });
        b.tri(...t.map((q) => [q[0], yb + THICK + H(c, q), q[1]]), rgb, tile, { uv: t.map(uv), bevd });
      }
    });
    // 檐口封边、檐底
    for (const c of oe) {
      const ha = hAt(c.a),
        hb = hAt(c.b);
      const mid = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2],
        hm = hAt(mid);
      const seg =
        hm - (ha + hb) / 2 > 0.05
          ? [
              [c.b, hb],
              [mid, hm],
              [c.a, ha],
            ]
          : [
              [c.b, hb],
              [c.a, ha],
            ];
      for (let q = 0; q < seg.length - 1; q++) {
        const [l, hl] = seg[q],
          [r, hr] = seg[q + 1];
        b.quad(
          [l[0], yb + hl, l[1]],
          [r[0], yb + hr, r[1]],
          [r[0], yb + THICK + hr, r[1]],
          [l[0], yb + THICK + hl, l[1]],
          trim,
          TILE_ID.plaster,
          { bev: [0, 0, 1, 1] },
        );
      }
    }
    for (const t of triangulate(base))
      b.tri(...[t[0], t[2], t[1]].map((q) => [q[0], yb, q[1]]), mul(trim, 0.6), TILE_ID.plaster);
    ringBand(b, base, y - 0.4, y - 0.1, EAVE - 0.12, 0, trim, TILE_ID.plaster, { under: true });
    // 山墙：没有坡面的边，从墙顶补到屋面
    if (use.length < oe.length)
      for (const c of e) {
        const steps = Math.max(2, Math.ceil(c.l / 1.5) & ~1);
        for (let q = 0; q < steps; q++) {
          const L = [c.b[0] + (c.a[0] - c.b[0]) * (q / steps), c.b[1] + (c.a[1] - c.b[1]) * (q / steps)],
            R = [c.b[0] + (c.a[0] - c.b[0]) * ((q + 1) / steps), c.b[1] + (c.a[1] - c.b[1]) * ((q + 1) / steps)];
          const hl = Math.max(0, hAt(L)),
            hr = Math.max(0, hAt(R));
          if (hl + hr < 0.3) continue;
          b.quad(
            [L[0], y - 0.1, L[1]],
            [R[0], y - 0.1, R[1]],
            [R[0], yb + 0.05 + hr, R[1]],
            [L[0], yb + 0.05 + hl, L[1]],
            wall,
            patternTile,
            {
              uv: [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ].map(([u, v]) => [(q + u) * (c.l / steps), y + v * (u ? hr : hl)]),
            },
          );
        }
      }
  }
}

/** 穹顶、圆锥、洋葱顶：旋转面，母线平滑 */
function roundRoof(b, { bd, ring, roof, y, rgb, tile, s, trim }) {
  const xs = ring.map((q) => q[0]),
    zs = ring.map((q) => q[1]);
  const w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...zs) - Math.min(...zs);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2,
    cz = (Math.max(...zs) + Math.min(...zs)) / 2;
  const R = Math.min(w, h) / 2;
  const rise = bd.roofHeight ? bd.roofHeight / s : roof === 'cone' ? R * 1.2 : roof === 'onion' ? R * 2.2 : R;
  polyTop(b, ring, [], y + 0.02, DECK, TILE_ID.plaster_top);
  ringBand(b, ring, y - 0.4, y + 0.3, 0.3, 0.1, trim, TILE_ID.plaster, { under: true });
  const prof = [];
  const N = roof === 'cone' ? 2 : 10;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    if (roof === 'cone') prof.push([R * (1 - t) + 0.01, rise * t]);
    else if (roof === 'dome') prof.push([R * Math.cos(t * 1.5708) + 0.01, rise * Math.sin(t * 1.5708)]);
    else
      prof.push([
        R * (t < 0.35 ? 0.85 + t * 0.6 : 1.06 * Math.max(0, Math.cos(((t - 0.35) / 0.65) * 1.5708)) ** 1.4) + 0.01,
        rise * t,
      ]);
  }
  const M = 24;
  const nrm = (i, a) => {
    const p = prof[Math.max(0, i - 1)],
      q = prof[Math.min(N, i + 1)];
    const dr = q[0] - p[0],
      dy = q[1] - p[1],
      l = Math.hypot(dr, dy) || 1;
    return [(Math.sin(a) * dy) / l, -dr / l, (Math.cos(a) * dy) / l];
  };
  for (let i = 0; i < N; i++)
    for (let k = 0; k < M; k++) {
      const a = (k / M) * 6.28319,
        c = ((k + 1) / M) * 6.28319;
      const P = (t, q) => [cx + Math.sin(t) * q[0], y + 0.1 + q[1], cz + Math.cos(t) * q[0]];
      b.quad(P(a, prof[i]), P(c, prof[i]), P(c, prof[i + 1]), P(a, prof[i + 1]), rgb, tile, {
        normals: [nrm(i, a), nrm(i, c), nrm(i + 1, c), nrm(i + 1, a)],
        uv: [
          [a * R, prof[i][1]],
          [c * R, prof[i][1]],
          [c * R, prof[i + 1][1]],
          [a * R, prof[i + 1][1]],
        ],
      });
    }
  b.cylinder([cx, y + 0.1 + rise, cz], 0.14, 0.02, 1.6, STEEL, TILE_ID.metal, { sides: 6, cap: false });
}
