import { describe, it, expect } from 'vitest';
import { World } from '../src/engine/world.js';
import { fillPolygon, strokePolyline, rasterMask } from '../src/engine/raster.js';
import {
  voxelizeCampus,
  voxelizeBuilding,
  distanceTransform,
  chooseRoof,
  GROUND,
  ROAD,
} from '../src/engine/voxelize.js';
import { meshChunk } from '../src/engine/mesher.js';
import { makeConfig } from '../src/engine/config.js';
import { typeName } from '../src/engine/palette.js';

const rect = (x0, z0, x1, z1) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

function miniCampus(extra = {}) {
  return {
    version: 1,
    id: 'mini',
    name: 'Mini',
    origin: { lat: 0, lon: 0 },
    attribution: '',
    bounds: { minX: -40, minZ: -40, maxX: 40, maxZ: 40 },
    buildings: [{ id: 'b1', kind: 'teaching', levels: 3, height: 10.5, footprint: rect(-10, -10, 10, 0) }],
    roads: [
      {
        id: 'r1',
        kind: 'minor',
        width: 6,
        points: [
          [-40, 20],
          [40, 20],
        ],
      },
    ],
    areas: [{ id: 'a1', kind: 'water', polygon: rect(20, -30, 30, -20) }],
    waterways: [],
    trees: [[-30, -30]],
    ...extra,
  };
}

describe('world', () => {
  it('stores blocks in 32x32 chunks and grows column height on demand', () => {
    const w = new World(32);
    w.set(-1, 0, -1, 5);
    w.set(40, 70, 3, 9);
    expect(w.get(-1, 0, -1)).toBe(5);
    expect(w.get(40, 70, 3)).toBe(9);
    expect(w.chunks.has('-1,-1')).toBe(true);
    expect(w.chunkAt(1, 0).height).toBe(80);
    expect(w.surfaceY(40, 3)).toBe(70);
  });
});

describe('raster', () => {
  it('fills polygons by cell centre', () => {
    const cells = [];
    fillPolygon([rect(0, 0, 4, 3)], 1, (x, z) => cells.push([x, z]));
    expect(cells).toHaveLength(12);
    const holed = rasterMask([rect(0, 0, 10, 10), rect(3, 3, 7, 7)], 1);
    expect(holed.count).toBe(100 - 16);
  });
  it('respects voxel size', () => {
    expect(rasterMask([rect(0, 0, 10, 10)], 2).count).toBe(25);
  });
  it('strokes thick lines', () => {
    const cells = [];
    strokePolyline(
      [
        [0, 0.5],
        [10, 0.5],
      ],
      2,
      1,
      (x, z) => cells.push([x, z]),
    );
    expect(cells.length).toBeGreaterThanOrEqual(20);
    expect(cells.every(([, z]) => z >= -1 && z <= 1)).toBe(true);
  });
  it('computes distance to the outside', () => {
    const m = rasterMask([rect(0, 0, 5, 5)], 1);
    const d = distanceTransform(m.mask, m.w, m.h);
    expect(Math.max(...d)).toBe(3);
  });
});

describe('voxelizeCampus', () => {
  const { world, buildings, bounds } = voxelizeCampus(miniCampus());
  it('lays ground, water and roads', () => {
    expect(world.get(-35, 0, -5)).toBe(GROUND.default);
    expect(world.get(25, 0, -25)).toBe(GROUND.water);
    expect(world.get(0, 0, 20)).toBe(ROAD.minor);
    expect(bounds).toEqual({ x0: -40, z0: -40, x1: 39, z1: 39 });
  });
  it('extrudes buildings by storey with windows, door and a flat roof', () => {
    expect(buildings).toHaveLength(1);
    const b = buildings[0];
    expect(b.cells).toBe(200);
    // 3 层 × 每层 4 格 = 12 格墙 + 女儿墙
    expect(b.top).toBe(12);
    expect(world.surfaceY(-5, -5)).toBe(12);
    expect(world.surfaceY(-10, -10)).toBe(13);
    const facade = [];
    for (let y = 1; y <= 12; y++) facade.push(typeName(world.get(-5, y, -10)));
    expect(facade).toContain('glass');
    // 南面（z 最大的一排）中间有门
    const south = [];
    for (let x = -10; x < 10; x++) south.push(typeName(world.get(x, 1, -1)));
    expect(south).toContain('wood');
  });
  it('plants trees on grass', () => {
    expect(typeName(world.get(-30, 1, -30))).toBe('trunk');
  });
  it('is deterministic', () => {
    const again = voxelizeCampus(miniCampus()).world;
    for (const [k, c] of world.chunks) expect(again.chunks.get(k).data).toEqual(c.data);
  });
  it('honours voxelSize', () => {
    const r = voxelizeCampus(miniCampus(), { config: { voxelSize: 2 } });
    expect(r.bounds).toEqual({ x0: -20, z0: -20, x1: 19, z1: 19 });
    expect(r.buildings[0].cells).toBe(50);
  });
  it('can skip buildings (landmark clearing)', () => {
    const r = voxelizeCampus(miniCampus(), { skipBuildings: new Set(['b1']) });
    expect(r.buildings).toHaveLength(0);
    expect(r.world.get(-5, 1, -5)).toBe(0);
  });
});

describe('roofs', () => {
  const cfg = makeConfig();
  it('picks pitched roofs for small low houses', () => {
    expect(chooseRoof({ levels: 2, kind: 'residential' }, 150)).toBe('hipped');
    expect(chooseRoof({ levels: 5, kind: 'teaching' }, 150)).toBe('flat');
    expect(chooseRoof({ levels: 5, kind: 'teaching', roofShape: 'gabled' }, 150)).toBe('gabled');
  });
  it('builds a hipped roof that rises toward the middle', () => {
    const w = new World();
    voxelizeBuilding(
      w,
      { id: 'h', kind: 'residential', levels: 1, height: 3, roofShape: 'hipped', footprint: rect(0, 0, 9, 9) },
      cfg,
    );
    expect(w.surfaceY(4, 4)).toBeGreaterThan(w.surfaceY(0, 4));
    expect(typeName(w.get(4, w.surfaceY(4, 4), 4))).toBe('roof_tile');
  });
  it('builds a gabled roof along the long side', () => {
    const w = new World();
    voxelizeBuilding(
      w,
      { id: 'g', kind: 'residential', levels: 1, height: 3, roofShape: 'gabled', footprint: rect(0, 0, 20, 8) },
      cfg,
    );
    expect(w.surfaceY(10, 4)).toBeGreaterThan(w.surfaceY(10, 0));
    expect(w.surfaceY(3, 4)).toBe(w.surfaceY(16, 4));
  });
});

describe('mesher', () => {
  it('only emits visible faces and merges coplanar ones', () => {
    const w = new World();
    for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 2; y++) w.set(x, y, z, 2);
    const m = meshChunk(w, w.chunkAt(0, 0), { ao: false });
    // 顶面 1 个 + 4 个侧面（底面不画，y<0 视为实心）
    expect(m.faces).toBe(5);
    expect(m.opaque.index.length).toBe(5 * 6);
    expect(m.transparent).toBe(null);
  });
  it('produces outward facing triangles', () => {
    const w = new World();
    w.set(1, 1, 1, 82);
    const m = meshChunk(w, w.chunkAt(0, 0), { ao: false });
    expect(m.faces).toBe(6);
    const { position: p, normal: nr, index } = m.opaque;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]].map((i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]);
      const e1 = b.map((v, k) => v - a[k]),
        e2 = c.map((v, k) => v - a[k]);
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const n = [nr[index[t] * 3], nr[index[t] * 3 + 1], nr[index[t] * 3 + 2]];
      expect(cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2]).toBeGreaterThan(0);
    }
  });
  it('culls faces between chunks and puts glass and water in the transparent mesh', () => {
    const w = new World();
    for (let x = 30; x < 34; x++) w.set(x, 1, 0, 82);
    const a = meshChunk(w, w.chunkAt(0, 0), { ao: false });
    expect(a.faces).toBe(5); // 被相邻区块挡住的那一面不画
    w.set(5, 1, 5, 136);
    w.set(8, 0, 8, 225);
    const b = meshChunk(w, w.chunkAt(0, 0), { ao: false });
    expect(b.transparent.index.length).toBeGreaterThan(0);
  });
  it('darkens corners with ambient occlusion', () => {
    const w = new World();
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) w.set(x, 0, z, 2);
    w.set(2, 1, 2, 82);
    const m = meshChunk(w, w.chunkAt(0, 0));
    const c = m.opaque.color;
    let min = 1,
      max = 0;
    for (let i = 0; i < c.length; i += 3) {
      min = Math.min(min, c[i + 1]);
      max = Math.max(max, c[i + 1]);
    }
    expect(min / max).toBeLessThan(0.8);
  });
});

import { downsampleWorld } from '../src/engine/lod.js';
import { buildAtlasPixels, TILE } from '../src/engine/atlas.js';
import { TILE_NAMES } from '../src/engine/tiles.js';
describe('lod and atlas', () => {
  it('downsamples 2x with majority voting and keeps the ground', () => {
    const w = new World();
    for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) w.set(x, 0, z, 2);
    for (let y = 1; y <= 6; y++) for (let x = 2; x < 6; x++) w.set(x, y, 2, 82);
    const d = downsampleWorld(w, 2);
    expect(d.chunkSize).toBe(16);
    expect(d.get(0, 0, 0)).toBe(2);
    expect(d.get(1, 1, 1)).toBe(82);
    const m = meshChunk(d, d.chunkAt(0, 0), { ao: false });
    expect(m.faces).toBeGreaterThan(0);
  });
  it('generates one tile per texture', () => {
    const a = buildAtlasPixels();
    expect(a.width).toBe(8 * TILE);
    expect(a.cols * a.rows).toBeGreaterThanOrEqual(TILE_NAMES.length);
    expect(a.pixels.length).toBe(a.width * a.height * 4);
  });
});
