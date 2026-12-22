// 地面：草地、广场、球场、水面、道路按矢量轮廓铺，边缘是直的 / 圆的，不再是 1 米一格的台阶。
// 所有层都在同一个平面上，按层序用深度偏移和模板缓冲错开；路口按“先描边、后填路面”的顺序自然接好。
import { alongPolyline } from '../data/polyline.js';
import { TILE_ID, MeshBuilder, hexRgb } from './builder.js';
import { cleanRing, triangulate, offsetRing, clipHalf, signedArea, edgesOf } from './polygon.js';

export const LAYERS = ['base', 'green', 'paved', 'court', 'bank', 'water', 'walk', 'kerb', 'road', 'mark'];
const Y = 1;
/** 地面各部分的颜色（线性 RGB） */
export const GROUND_RGB = {
  grass: hexRgb('#69a548'),
  lawn: hexRgb('#74b04c'),
  woods: hexRgb('#568c42'),
  garden: hexRgb('#6fab4a'),
  plaza: hexRgb('#cfc6b4'),
  parking: hexRgb('#8b9097'),
  pitch: hexRgb('#5fb24a'),
  track: hexRgb('#cf5f48'),
  sand: hexRgb('#ecd9a8'),
  yard: hexRgb('#c3beb1'),
  bank: hexRgb('#b9ac90'),
  water: hexRgb('#3fb0c8'),
  walk: hexRgb('#d3cab9'),
  kerb: hexRgb('#e6e0d2'),
  major: hexRgb('#6d737d'),
  minor: hexRgb('#757b85'),
  service: hexRgb('#878c93'),
  path: hexRgb('#d9cdb6'),
  steps: hexRgb('#c9bda6'),
  white: hexRgb('#f4f2ea'),
};
const C = GROUND_RGB;
const ORDER = { path: 0, steps: 0, service: 1, minor: 2, major: 3 };

/** 三角形最长不超过这么多格：上千米的大三角形贴着镜头时深度算不准，会盖住离地一两厘米的东西 */
const CELL = 32;

/** 沿 size 格一条的网格线把三角形切碎 */
export function splitTriangle(t, size) {
  const xs = t.map((p) => p[0]),
    zs = t.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs) / size),
    x1 = Math.ceil(Math.max(...xs) / size),
    z0 = Math.floor(Math.min(...zs) / size),
    z1 = Math.ceil(Math.max(...zs) / size);
  if (x1 - x0 <= 1 && z1 - z0 <= 1) return [t];
  const out = [];
  for (let i = x0; i < x1; i++) {
    const col = clipHalf(clipHalf(t, 1, 0, (i + 1) * size), -1, 0, -i * size);
    if (col.length < 3) continue;
    for (let j = z0; j < z1; j++) {
      const q = clipHalf(clipHalf(col, 0, 1, (j + 1) * size), 0, -1, -j * size);
      for (let k = 2; k < q.length; k++) out.push([q[0], q[k - 1], q[k]]);
    }
  }
  return out;
}

export function buildGround(campus, { s, bounds, coast }) {
  const L = Object.fromEntries(LAYERS.map((k) => [k, new MeshBuilder()]));
  const R = (r) => r.map(([x, z]) => [x / s, z / s]);
  const B = { x0: bounds.x0, x1: bounds.x1 + 1, z0: bounds.z0, z1: bounds.z1 + 1 };
  const rect = [
    [B.x0, B.z0],
    [B.x1, B.z0],
    [B.x1, B.z1],
    [B.x0, B.z1],
  ];
  const inside = (r) => {
    let q = clipHalf(r, 1, 0, B.x1);
    q = clipHalf(q, -1, 0, -B.x0);
    q = clipHalf(q, 0, 1, B.z1);
    q = clipHalf(q, 0, -1, -B.z0);
    return q.length >= 3 ? q : null;
  };
  const fill = (b, ring, holes, rgb, tile) => {
    for (const t of triangulate(ring, holes))
      for (const [a, c, d] of splitTriangle(t, CELL))
        b.tri(...[a, c, d].map((p) => [p[0], Y, p[1]]), rgb, tile, { uv: [a, c, d] });
  };

  // 底：整片草地。靠海的学校沿海岸线裁掉海面，再铺一条沙滩
  if (coast) {
    const line = R(coast.line)
      .slice()
      .sort((a, b) => a[1] - b[1]);
    const east = coast.sea === 'east';
    const strip = (d0, d1) => {
      // 离海岸 d0 ~ d1 米的带子（往陆地方向）
      const at = (d) => line.map(([x, z]) => [x + (east ? -d : d) / s, z]);
      return [...at(d0), ...at(d1).reverse()];
    };
    const land = east
      ? [...line, [B.x0, line[line.length - 1][1]], [B.x0, line[0][1]]]
      : [...line, [B.x1, line[line.length - 1][1]], [B.x1, line[0][1]]];
    const clippedLand = inside(orient(land)),
      beach = inside(orient(strip(0, coast.beach)));
    fill(L.base, clippedLand ?? rect, [], C.grass, TILE_ID.grass_top);
    if (beach && clippedLand) fill(L.green, beach, [], C.sand, TILE_ID.sand);
  } else fill(L.base, rect, [], C.grass, TILE_ID.grass_top);

  const AREA = {
    grass: ['green', C.lawn, 'grass_top'],
    garden: ['green', C.garden, 'grass_top'],
    forest: ['green', C.woods, 'grass_top'],
    parking: ['paved', C.parking, 'asphalt'],
    plaza: ['paved', C.plaza, 'paving'],
    yard: ['paved', C.yard, 'paving'],
    sand: ['paved', C.sand, 'sand'],
    pitch: ['court', C.pitch, 'grass_side'],
    track: ['court', C.track, 'plaster'],
    water: ['water', C.water, 'water'],
  };
  for (const a of campus.areas) {
    const spec = AREA[a.kind];
    if (!spec) continue;
    const ring = cleanRing(R(a.polygon), 0.2, 0.01);
    if (ring.length < 3) continue;
    const holes = (a.holes ?? []).map((h) => cleanRing(R(h), 0.2, 0.01)).filter((h) => h.length >= 3);
    const q = inside(ring) ?? ring;
    fill(L[spec[0]], q, holes, spec[1], TILE_ID[spec[2]]);
    if (a.kind === 'water')
      for (const r of [ring, ...holes]) stroke(L.bank, [...r, r[0]], 2.2 / s, C.bank, TILE_ID.stone);
    if (a.kind === 'plaza') stroke(L.kerb, [...ring, ring[0]], 0.35 / s, C.kerb, TILE_ID.plaster);
    if (a.kind === 'track') track(L, ring, holes, s);
    if (a.kind === 'pitch') pitch(L.mark, ring, s);
  }
  for (const w of campus.waterways) {
    stroke(L.bank, R(w.points), (w.width + 2) / s, C.bank, TILE_ID.stone);
    stroke(L.water, R(w.points), w.width / s, C.water, TILE_ID.water);
  }

  const roads = campus.roads.slice().sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  for (const r of roads) {
    const pts = R(r.points),
      w = r.width / s;
    const paved = r.kind === 'path' || r.kind === 'steps';
    if (r.kind === 'major' || r.kind === 'minor') stroke(L.walk, pts, w + 4.2 / s, C.walk, TILE_ID.paving);
    if (paved) {
      // 步道只有浅色描边，不盖住车行道
      stroke(L.walk, pts, w + 0.4 / s, C.kerb, TILE_ID.plaster);
      stroke(L.kerb, pts, w, C[r.kind], TILE_ID.paving);
      continue;
    }
    stroke(L.kerb, pts, w + 0.6 / s, C.kerb, TILE_ID.plaster);
    stroke(L.road, pts, w, C[r.kind], TILE_ID.asphalt);
    if (r.kind === 'major') dashes(L.mark, r.points, s, 0, 4, 9);
    if (r.kind === 'minor') dashes(L.mark, r.points, s, 0, 2.4, 8);
  }
  return Object.fromEntries(LAYERS.map((k) => [k, L[k].finish()]));
}

const orient = (r) => (signedArea(r) < 0 ? r.slice().reverse() : r);

/** 折线描成带子：每段一个矩形，拐角和端点补圆 */
export function stroke(b, pts, width, rgb, tile) {
  const h = width / 2;
  const V = (x, z) => [x, Y, z];
  let last = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-4) continue;
    const dx = (bx - ax) / l,
      dz = (bz - az) / l,
      nx = -dz * h,
      nz = dx * h;
    const q = [
      [ax + nx, az + nz],
      [bx + nx, bz + nz],
      [bx - nx, bz - nz],
      [ax - nx, az - nz],
    ];
    b.quad(...q.map((p) => V(p[0], p[1])), rgb, tile, { uv: q });
    // 拐弯处的缺口用扇形补上
    const turn = last ? Math.abs(dx * last[1] - dz * last[0]) : 1;
    if (width > 0.8 && turn > 0.02) disc(b, ax, az, h, rgb, tile, width > 5 ? 14 : 9);
    if (i === pts.length - 2 && width > 0.8) disc(b, bx, bz, h, rgb, tile, width > 5 ? 14 : 9);
    last = [dx, dz];
  }
}
function disc(b, x, z, r, rgb, tile, n) {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28319,
      c = ((k + 1) / n) * 6.28319;
    const p = [
      [x, z],
      [x + Math.sin(a) * r, z + Math.cos(a) * r],
      [x + Math.sin(c) * r, z + Math.cos(c) * r],
    ];
    b.tri(...p.map((q) => [q[0], Y, q[1]]), rgb, tile, { uv: p });
  }
}

/** 路中间的虚线 */
function dashes(b, points, s, off, len, gap) {
  for (const p of alongPolyline(points, gap, gap / 2)) {
    const x = (p.x + p.nx * off) / s,
      z = (p.z + p.nz * off) / s,
      h = len / 2 / s;
    stroke(
      b,
      [
        [x - p.dx * h, z - p.dz * h],
        [x + p.dx * h, z + p.dz * h],
      ],
      0.16 / s,
      C.white,
      TILE_ID.plaster,
    );
  }
}

/** 跑道：分道线 + 里圈草坪 */
function track(L, ring, holes, s) {
  const area = Math.abs(signedArea(ring));
  if (area * s * s < 1500 || ring.length < 8) return;
  if (!holes.length) {
    const field = offsetRing(ring, -9.8 / s);
    if (signedArea(field) > area * 0.3)
      for (const t of triangulate(field))
        L.bank.tri(...t.map((p) => [p[0], Y, p[1]]), C.pitch, TILE_ID.grass_side, { uv: t });
  }
  for (let i = 0; i <= 8; i++) {
    const r = offsetRing(ring, -(0.25 + i * 1.18) / s);
    if (signedArea(r) < area * 0.3) break;
    stroke(L.mark, [...r, r[0]], 0.1 / s, C.white, TILE_ID.plaster);
  }
}

/** 球场白线：四边形场地画边线、中线、中圈 */
function pitch(b, ring, s) {
  const e = edgesOf(ring);
  if (ring.length !== 4) return;
  const r = offsetRing(ring, -0.8 / s);
  if (signedArea(r) < 60) return;
  stroke(b, [...r, r[0]], 0.14 / s, C.white, TILE_ID.plaster);
  const k = e[0].l > e[1].l ? 0 : 1;
  const mid = (i) => [(r[i % 4][0] + r[(i + 1) % 4][0]) / 2, (r[i % 4][1] + r[(i + 1) % 4][1]) / 2];
  const a = mid(k),
    c = mid(k + 2);
  stroke(b, [a, c], 0.14 / s, C.white, TILE_ID.plaster);
  const rad = Math.min(9.15 / s, Math.hypot(a[0] - c[0], a[1] - c[1]) * 0.16),
    cx = (a[0] + c[0]) / 2,
    cz = (a[1] + c[1]) / 2;
  const n = 28,
    circle = Array.from({ length: n + 1 }, (_, i) => [
      cx + Math.sin((i / n) * 6.28319) * rad,
      cz + Math.cos((i / n) * 6.28319) * rad,
    ]);
  stroke(b, circle, 0.14 / s, C.white, TILE_ID.plaster);
}

/**
 * 楼脚下的柔和暗部：贴地一圈渐变条。只有位置和透明度，单独一个材质。
 * @returns {{position:Float32Array, alpha:Float32Array, index:Uint32Array}|null}
 */
export function contactShadows(rings) {
  const pos = [],
    alpha = [],
    index = [];
  for (const { ring, y } of rings) {
    const O = offsetRing(ring, 1.5),
      I = offsetRing(ring, -0.2);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length,
        k = pos.length / 3;
      for (const [p, a] of [
        [O[j], 0],
        [O[i], 0],
        [I[i], 1],
        [I[j], 1],
      ]) {
        pos.push(p[0], y, p[1]);
        alpha.push(a);
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  return index.length
    ? { position: new Float32Array(pos), alpha: new Float32Array(alpha), index: new Uint32Array(index) }
    : null;
}
