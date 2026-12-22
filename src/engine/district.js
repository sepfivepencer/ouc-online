// 校园边界外的街区：房子、马路、水泥地的网格（Worker 里算）。只看不进：没有碰撞，也没有室内。
// 边界里的那部分由 data/district.js 并进校园，和校园一起生成。
import { createTerrain } from './terrain.js';
import { ROAD, BUILDING_STYLE } from './voxelize.js';
import { idx, nearestColour } from './palette.js';
import { hashString, mulberry32 } from './rng.js';
import { MeshBuilder, TILE_ID, rgbOf } from '../smooth/builder.js';
import { buildBuilding } from '../smooth/buildings.js';
import { cleanRing, edgesOf, offsetRing, signedArea, triangulate } from '../smooth/polygon.js';
import { GROUND_RGB, splitTriangle, stroke } from '../smooth/ground.js';

const TILE = 256; // 多少米合并成一个网格，方便视锥剔除

/** 折线每隔 step 米插一个点，好贴着起伏的地面 */
function subdivide(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1],
      [bx, bz] = pts[i],
      n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** 方块画风的远处房子：墙、每层一条窗带、平顶或一级级收上去的坡顶 */
function blockHouse(b, bd, seed) {
  const ring = cleanRing(bd.footprint);
  if (ring.length < 3 || signedArea(ring) < 3) return;
  const style = BUILDING_STYLE[bd.kind] ?? BUILDING_STYLE.other;
  const rng = mulberry32(hashString(bd.id) ^ seed);
  const wall = rgbOf(style.wall[rng() < 0.5 ? 0 : 1]),
    roof = rgbOf(bd.roofColour ? nearestColour(bd.roofColour, ['roof_tile', 'roof_metal', 'brick']) : style.roof);
  const glass = rgbOf(idx('glass', 8)),
    lit = rgbOf(idx('window_lit', 2));
  const band = (r, y0, y1, rgb, tile, glow = 0) => {
    for (const e of edgesOf(r))
      b.quad([e.b[0], y0, e.b[1]], [e.a[0], y0, e.a[1]], [e.a[0], y1, e.a[1]], [e.b[0], y1, e.b[1]], rgb, tile, {
        glow,
      });
  };
  const cap = (r, y, rgb, tile) => {
    for (const t of triangulate(r)) b.tri(...t.map((p) => [p[0], y, p[1]]), rgb, tile);
  };
  const top = 1 + bd.levels * 3;
  band(ring, 1, top, wall, TILE_ID.plaster);
  for (const e of edgesOf(ring)) {
    if (e.l < 3) continue;
    const out = 0.06,
      m = Math.min(1, e.l * 0.15);
    const L = [e.b[0] - e.dx * m + e.nx * out, e.b[1] - e.dz * m + e.nz * out],
      R = [e.a[0] + e.dx * m + e.nx * out, e.a[1] + e.dz * m + e.nz * out];
    for (let k = 0; k < bd.levels; k++) {
      const y = 2 + k * 3,
        on = rng() < 0.35;
      b.quad(
        [L[0], y, L[1]],
        [R[0], y, R[1]],
        [R[0], y + 1, R[1]],
        [L[0], y + 1, L[1]],
        on ? lit : glass,
        TILE_ID.window,
        { glow: on ? 1 : 0 },
      );
    }
  }
  if (bd.roofShape === 'flat') {
    cap(ring, top, rgbOf(idx('paving', 2)), TILE_ID.paving);
    return;
  }
  let r = offsetRing(ring, 0.5),
    y = top;
  for (let k = 0; k < 3; k++) {
    band(r, y, y + 1, roof, TILE_ID.roof_tile);
    cap(r, y + 1, roof, TILE_ID.roof_tile);
    const next = offsetRing(r, -1.5);
    if (signedArea(next) < 6 || edgesOf(next).some((e, i) => e.dx * edgesOf(r)[i].dx + e.dz * edgesOf(r)[i].dz < 0))
      break;
    r = next;
    y++;
  }
}

/**
 * @param {ReturnType<typeof import('../data/district.js').expandDistrict>} district
 * @param {{surroundings?:object|null, bounds:object, config:object, seed:number, smooth:boolean}} p
 * @returns {{buildings:object[], ground:object|null}|null} MeshBuilder.finish() 的数组，单位米
 */
export function buildDistrict(district, { surroundings, bounds, config, seed, smooth }) {
  if (!district) return null;
  const { groundY } = createTerrain({ surroundings, bounds, voxelSize: config.voxelSize, smooth });
  const cfg = { ...config, voxelSize: 1 };
  const tiles = new Map();
  for (const bd of district.buildings) {
    if (bd.inside) continue;
    const [x, z] = bd.footprint[0],
      key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, new MeshBuilder());
    const b = tiles.get(key),
      from = b.count;
    if (smooth) buildBuilding(b, bd, cfg, seed, { simple: true });
    else blockHouse(b, bd, seed);
    // 坡地上按最低的墙脚放，不会悬空
    const dy = Math.min(...bd.footprint.map(([px, pz]) => groundY(px, pz))) - 1;
    for (let i = from; i < b.count; i++) b.a.position[i * 3 + 1] += dy;
  }

  const b = new MeshBuilder();
  const drape = (from, lift) => {
    const p = b.a.position;
    for (let i = from; i < b.count; i++) p[i * 3 + 1] = groundY(p[i * 3], p[i * 3 + 2]) + lift;
  };
  for (const y of district.yards) {
    if (y.inside) continue;
    const rgb = smooth ? GROUND_RGB.yard : rgbOf(idx('paving', 2));
    for (const t of triangulate(y.polygon, y.holes))
      for (const q of splitTriangle(t, 32)) b.tri(...q.map((p) => [p[0], 0, p[1]]), rgb, TILE_ID.paving, { uv: q });
  }
  drape(0, 0.03);
  const rank = { path: 0, service: 1, minor: 2, major: 3 };
  for (const r of district.roads.filter((q) => !q.inside).sort((p, q) => rank[p.kind] - rank[q.kind])) {
    const from = b.count,
      paved = r.kind === 'path';
    stroke(
      b,
      subdivide(r.points, 12),
      r.width,
      smooth ? GROUND_RGB[r.kind] : rgbOf(ROAD[r.kind]),
      paved ? TILE_ID.paving : TILE_ID.asphalt,
    );
    drape(from, 0.05 + rank[r.kind] * 0.02);
  }
  return { buildings: [...tiles.values()].map((t) => t.finish()).filter(Boolean), ground: b.finish() };
}
