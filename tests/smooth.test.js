import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildWorld } from '../src/engine/buildWorld.js';
import { makeConfig } from '../src/engine/config.js';
import { idx } from '../src/engine/palette.js';
import { MeshBuilder, TILE_ID, EDGE_SCALE, FAR } from '../src/smooth/builder.js';
import { cleanRing, clipHalf, isConvex, offsetRing, signedArea, triangulate } from '../src/smooth/polygon.js';
import { buildGround, splitTriangle, LAYERS } from '../src/smooth/ground.js';
import { buildBuilding, rectCover, wallRuns } from '../src/smooth/buildings.js';
import { edgesOf } from '../src/smooth/polygon.js';
import { meshVolume } from '../src/smooth/volume.js';
import { buildSmooth } from '../src/smooth/build.js';
import { currentStyle } from '../src/app/visualStyle.js';
import { createSmoothCampus } from '../src/smooth/smoothCampus.js';
import * as THREE from 'three';

const areaOf = (tris) => tris.reduce((s, t) => s + Math.abs(signedArea(t)), 0);
const turn = (r, deg) => {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return r.map(([x, z]) => [x * c - z * s, x * s + z * c]);
};
const box = (w, d) => [
  [0, 0],
  [w, 0],
  [w, d],
  [0, d],
];
/** 逐顶点、逐三角形检查一个网格 */
function check(m) {
  const n = m.position.length / 3;
  expect(m.position.every(Number.isFinite)).toBe(true);
  expect(m.uvm.every(Number.isFinite)).toBe(true);
  expect(m.index.every((i) => i < n)).toBe(true);
  for (let i = 0; i < n; i++)
    if (!m.normal[i * 3] && !m.normal[i * 3 + 1] && !m.normal[i * 3 + 2]) expect.fail(`第 ${i} 个顶点的法线长度是 0`);
  for (const [k, size] of [
    ['normal', 3],
    ['color', 3],
    ['tile', 1],
    ['glow', 1],
    ['uvm', 2],
    ['bev', 4],
    ['occ', 4],
    ['fac', 4],
    ['bid', 1],
  ])
    expect(m[k].length, k).toBe(n * size);
}
const vertices = (m) =>
  Array.from({ length: m.position.length / 3 }, (_, i) => ({
    p: [...m.position.subarray(i * 3, i * 3 + 3)],
    n: [...m.normal.subarray(i * 3, i * 3 + 3)].map((v) => v / 127),
    tile: m.tile[i],
  }));

describe('smooth style: polygons', () => {
  it('cleans up duplicate and collinear points and fixes the winding', () => {
    const r = cleanRing([
      [0, 0],
      [0, 10],
      [0, 10],
      [10, 10],
      [10, 5],
      [10, 0],
    ]);
    expect(r).toHaveLength(4);
    expect(signedArea(r)).toBeCloseTo(100);
  });
  it('offsets outwards by the given distance on every side', () => {
    expect(signedArea(offsetRing(box(10, 6), 1))).toBeCloseTo(12 * 8);
    expect(signedArea(offsetRing(box(10, 6), -1))).toBeCloseTo(8 * 4);
  });
  it('triangulates a ring with a courtyard, all facing up', () => {
    const tris = triangulate(box(20, 20), [
      [
        [5, 5],
        [15, 5],
        [15, 15],
        [5, 15],
      ],
    ]);
    expect(areaOf(tris)).toBeCloseTo(300);
    for (const [a, b, c] of tris)
      expect((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])).toBeGreaterThan(0);
  });
  it('clips by a half plane and recognises convex rings', () => {
    expect(signedArea(clipHalf(box(10, 10), 1, 0, 4))).toBeCloseTo(40);
    expect(isConvex(box(10, 10))).toBe(true);
    expect(
      isConvex([
        [0, 0],
        [10, 0],
        [10, 5],
        [5, 5],
        [5, 10],
        [0, 10],
      ]),
    ).toBe(false);
  });
  it('cuts huge ground triangles into small ones without losing area', () => {
    const t = [
      [-998, -1075],
      [841, -1075],
      [841, 1220],
    ];
    const parts = splitTriangle(t, 96);
    expect(areaOf(parts)).toBeCloseTo(Math.abs(signedArea(t)), 1);
    for (const p of parts)
      for (const k of [0, 1])
        expect(Math.max(...p.map((q) => q[k])) - Math.min(...p.map((q) => q[k]))).toBeLessThanOrEqual(96.001);
    expect(
      splitTriangle(
        [
          [1, 1],
          [5, 1],
          [5, 5],
        ],
        96,
      ),
    ).toHaveLength(1);
  });
});

describe('smooth style: mesh builder', () => {
  it('keeps every vertex when it grows past its capacity', () => {
    const b = new MeshBuilder();
    b.id = 7;
    for (let i = 0; i < 500; i++)
      b.quad([i, 0, 0], [i + 1, 0, 0], [i + 1, 2, 0], [i, 2, 0], [0.5, 0.25, 1], TILE_ID.brick, { bev: [1, 0, 0, 0] });
    const m = b.finish();
    check(m);
    expect(m.index.length).toBe(3000);
    expect(m.position[499 * 12]).toBe(499);
    expect([...m.color.subarray(0, 3)].map((v) => +(v / 65535).toFixed(2))).toEqual([0.5, 0.25, 1]);
    expect(m.bid[1999]).toBe(7);
    // 第一个角在左棱上，第二个角离左棱 1 米；没标的边都很远
    expect(m.bev[0] * EDGE_SCALE).toBe(0);
    expect(m.bev[4] * EDGE_SCALE).toBe(1);
    expect(m.bev[1] * EDGE_SCALE).toBe(FAR);
  });
  it('gives degenerate faces a usable normal', () => {
    const b = new MeshBuilder();
    b.quad([0, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0], [1, 1, 1], TILE_ID.plaster);
    check(b.finish());
  });
  it('returns null when nothing was added', () => expect(new MeshBuilder().finish()).toBeNull());
});

describe('smooth style: buildings', () => {
  const cfg = makeConfig();
  const make = (footprint, extra = {}) => {
    const b = new MeshBuilder();
    const ok = buildBuilding(b, { id: 'w1', kind: 'teaching', levels: 4, height: 16, footprint, ...extra }, cfg, 1);
    return { ok, m: b.finish() };
  };

  it('puts the walls exactly on a slanted footprint instead of in steps', () => {
    const ring = cleanRing(turn(box(40, 14), 27));
    const { ok, m } = make(ring);
    expect(ok).toBe(true);
    check(m);
    const edges = edgesOf(ring);
    const walls = vertices(m).filter((v) => v.tile >= 64);
    expect(walls).toHaveLength(16);
    for (const { p, n } of walls) {
      const e = edges.find((k) => k.nx * n[0] + k.nz * n[2] > 0.99);
      expect(Math.abs((p[0] - e.a[0]) * e.nx + (p[2] - e.a[1]) * e.nz)).toBeLessThan(0.01);
    }
  });
  it.each(['flat', 'gabled', 'hipped', 'skillion', 'pyramidal', 'mansard', 'gambrel', 'dome', 'cone', 'onion'])(
    'makes a valid %s roof',
    (roof) => {
      const { m } = make(turn(box(24, 12), 15), { roof, roofShape: roof });
      check(m);
      const top = Math.max(...vertices(m).map((v) => v.p[1]));
      expect(top).toBeGreaterThan(17);
      expect(top).toBeLessThan(60);
    },
  );
  it('keeps the courtyard open', () => {
    const hole = [
      [15, 15],
      [25, 15],
      [25, 25],
      [15, 25],
    ];
    const { m } = make(box(40, 40), { holes: [hole] });
    check(m);
    const inside = [];
    for (let i = 0; i < m.index.length; i += 3) {
      const t = [0, 1, 2].map((k) => m.index[i + k]),
        c = [0, 2].map((a) => t.reduce((s, v) => s + m.position[v * 3 + a], 0) / 3);
      if (m.normal[t[0] * 3 + 1] > 120 && c[0] > 17 && c[0] < 23 && c[1] > 17 && c[1] < 23) inside.push(c);
    }
    expect(inside).toHaveLength(0);
  });
  it('skips slivers', () =>
    expect(
      make([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]).ok,
    ).toBe(false));
  it('covers L shapes with rectangles and leaves odd shapes to a flat roof', () => {
    expect(
      rectCover([
        [0, 0],
        [20, 0],
        [20, 8],
        [8, 8],
        [8, 20],
        [0, 20],
      ]),
    ).toHaveLength(2);
    expect(
      rectCover([
        [0, 0],
        [20, 0],
        [10, 17],
      ]),
    ).toBeNull();
  });
  it('joins the segments of a curved wall into one run', () => {
    const arc = Array.from({ length: 24 }, (_, i) => [
      Math.cos((i / 24) * 6.28319) * 15,
      Math.sin((i / 24) * 6.28319) * 15,
    ]);
    expect(wallRuns(edgesOf(arc))).toHaveLength(1);
    expect(wallRuns(edgesOf(box(10, 10)))).toHaveLength(4);
  });
});

describe('smooth style: voxel models', () => {
  const volume = (W, H, D, at) => {
    const data = new Uint8Array(W * H * D);
    for (let y = 0; y < H; y++)
      for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) data[(y * D + z) * W + x] = at(x, y, z);
    return { W, H, D, data };
  };
  const mesh = (v, o) => {
    const opaque = new MeshBuilder(),
      clear = new MeshBuilder();
    meshVolume(v, { opaque, clear }, o);
    return opaque.finish();
  };

  it('merges a solid box into its five visible faces (the bottom sits on the ground)', () => {
    const m = mesh(volume(4, 3, 5, () => idx('brick', 0)));
    check(m);
    expect(m.index.length / 6).toBe(5);
  });
  it('sets windows back into the wall', () => {
    const m = mesh(volume(5, 5, 1, (x, y) => (x === 2 && y === 2 ? idx('glass', 0) : idx('brick', 0))));
    check(m);
    const z = vertices(m)
      .filter((v) => v.tile === TILE_ID.glass && v.n[2] > 0.9)
      .map((v) => v.p[2]);
    expect(z.length).toBe(4);
    for (const v of z) expect(v).toBeCloseTo(0.76);
  });
  it('turns a stepped roof into a slope', () => {
    // 双坡：两侧每往里一格高一格
    const roof = volume(9, 8, 12, (x, y) =>
      y <= 2 ? idx('brick', 0) : y - 3 <= Math.min(x, 8 - x) ? idx('roof_tile', 0) : 0,
    );
    const slanted = (m) => vertices(m).filter((v) => v.n[1] > 0.3 && v.n[1] < 0.95).length;
    expect(slanted(mesh(roof))).toBeGreaterThan(100);
    expect(slanted(mesh(roof, { roofs: false }))).toBe(0);
  });
});

describe('smooth style: whole campus', () => {
  let campus, result, model;
  beforeAll(() => {
    campus = JSON.parse(readFileSync('data/schools/ouc-west/campus.json', 'utf8'));
    result = buildWorld(campus, { config: { bridges: true }, keepVolumes: true });
    model = buildSmooth(campus, result, {});
  });
  it('builds a valid model for every building', () => {
    expect(Object.keys(model.ids).sort()).toEqual(result.buildings.map((b) => b.id).sort());
    for (const m of model.buildings) check(m);
    for (const k of LAYERS) if (model.ground[k]) check(model.ground[k]);
  });
  it('records one tree for every trunk that is still standing', () => {
    expect(model.trees.length).toBeGreaterThan(100);
    for (const t of model.trees) expect(result.world.get(Math.floor(t.x), 1, Math.floor(t.z))).toBeGreaterThan(0);
  });
  it('covers the whole campus with ground', () => {
    const g = buildGround(campus, { s: 1, bounds: result.bounds }).base,
      b = result.bounds;
    let area = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const t = [0, 1, 2].map((k) => {
        const v = g.index[i + k] * 3;
        return [g.position[v], g.position[v + 2]];
      });
      area += Math.abs(signedArea(t));
    }
    expect(area).toBeCloseTo((b.x1 + 1 - b.x0) * (b.z1 + 1 - b.z0), -1);
  });
});

describe('visual style setting', () => {
  const store = (v) => ({ getItem: () => v });
  it('defaults to smooth, remembers the choice, and lets the address override it', () => {
    expect(currentStyle('', store(null))).toBe('smooth');
    expect(currentStyle('', store('voxel'))).toBe('voxel');
    expect(currentStyle('?style=smooth', store('voxel'))).toBe('smooth');
    expect(currentStyle('?style=nonsense', store('nonsense'))).toBe('smooth');
    expect(currentStyle('', null)).toBe('smooth');
  });
});

describe('ground draw order', () => {
  it('upper layers draw first and mark their pixels so lower layers cannot cover them', () => {
    const quad = () => {
      const b = new MeshBuilder();
      b.quad([0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0], [1, 1, 1], 0);
      return b.finish();
    };
    const scene = new THREE.Scene();
    const ground = Object.fromEntries(LAYERS.map((k) => [k, quad()]));
    createSmoothCampus(scene, {}, {}, { buildings: [], landmarks: [], ground, trees: [], ids: {} }, {});
    const meshes = [];
    scene.traverse((o) => {
      if (o.isMesh) meshes.push(o);
    });
    expect(meshes).toHaveLength(LAYERS.length);
    const drawn = meshes.slice().sort((a, b) => a.renderOrder - b.renderOrder);
    expect(drawn.map((m) => LAYERS[meshes.indexOf(m)])).toEqual([...LAYERS].reverse());
    for (let i = 0; i < drawn.length; i++) {
      const m = drawn[i].material;
      expect([m.stencilWrite, m.stencilFunc, m.stencilZPass]).toEqual([
        true,
        THREE.GreaterEqualStencilFunc,
        THREE.ReplaceStencilOp,
      ]);
      if (i) expect(m.stencilRef).toBeLessThan(drawn[i - 1].material.stencilRef);
    }
  });
});
