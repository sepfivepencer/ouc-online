import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { expandDistrict, mergeDistrict } from '../src/data/district.js';
import { decodeTrees, treeShape } from '../src/data/trees.js';
import { buildWorld } from '../src/engine/buildWorld.js';
import { buildDistrict } from '../src/engine/district.js';
import { nearestRoad } from '../src/engine/busStops.js';
import { makeConfig } from '../src/engine/config.js';
import { strokePolyline } from '../src/engine/raster.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../data/schools/${p}.json`, import.meta.url)));
const campus = read('ouc-west/campus'),
  raw = read('ouc-west/district'),
  surroundings = read('ouc-west/surroundings');

describe('校外街区', () => {
  const d = expandDistrict(raw),
    b = campus.bounds;
  it('坐标解开后是闭合得上的轮廓，都在校园附近', () => {
    expect(d.buildings.length).toBeGreaterThan(800);
    for (const q of d.buildings) {
      expect(q.footprint.length).toBeGreaterThanOrEqual(3);
      for (const [x, z] of q.footprint) {
        expect(x > b.minX - 1000 && x < b.maxX + 1000 && z > b.minZ - 1000 && z < b.maxZ + 1000).toBe(true);
      }
    }
    expect(d.stops.map((s) => s.name)).toContain('高峪');
  });
  it('只把校园边界里的并进来，原来的数据不变', () => {
    const before = campus.buildings.length,
      m = mergeDistrict(campus, d);
    expect(m.buildings.length).toBe(before + d.buildings.filter((q) => q.inside).length);
    expect(campus.buildings.length).toBe(before);
    expect(mergeDistrict(campus, null)).toBe(campus);
    expect(expandDistrict(null)).toBeNull();
  });
  it('生成网格：房子落在地形上，不会悬空', () => {
    const s = 1,
      bounds = { x0: Math.floor(b.minX), z0: Math.floor(b.minZ), x1: Math.ceil(b.maxX) - 1, z1: Math.ceil(b.maxZ) - 1 };
    const out = buildDistrict(d, { surroundings, bounds, config: makeConfig({ voxelSize: s }), seed: 1, smooth: true });
    expect(out.buildings.length).toBeGreaterThan(0);
    for (const m of out.buildings) expect(m.position.every(Number.isFinite)).toBe(true);
    expect(out.ground.index.length).toBeGreaterThan(300);
  });
  it('公交站找得到旁边的马路', () => {
    const roads = campus.roads.concat(d.roads),
      stop = d.stops.find((q) => q.name === '高峪'),
      near = nearestRoad(roads, stop.x, stop.z);
    expect(near).toBeTruthy();
  });
});

it('马路画得满，不漏草地', () => {
  const seen = new Set();
  strokePolyline(
    [
      [-40, 0],
      [40, 0],
    ],
    12,
    1,
    (x, z) => seen.add(`${x},${z}`),
  );
  for (let z = -5; z < 5; z++) for (let x = -38; x < 38; x++) expect(seen.has(`${x},${z}`)).toBe(true);
});

describe('真实的树', () => {
  const trees = decodeTrees(read('tsinghua/trees'));
  it('解码后的树高、冠幅合理', () => {
    expect(trees.count).toBeGreaterThan(20000);
    let tall = 0;
    for (let i = 0; i < trees.count; i++) {
      expect(trees.height[i] >= 3 && trees.height[i] <= 50 && trees.crown[i] >= 1.1 && trees.crown[i] <= 6.6).toBe(
        true,
      );
      tall = Math.max(tall, trees.height[i]);
    }
    expect(tall).toBeGreaterThan(20);
    expect(decodeTrees(null)).toBeNull();
  });
  it('高树画出来差不多就是那么高，树冠不拖到地上', () => {
    const { h, r } = treeShape(18, 4, false),
      R = r * 1.22;
    expect(h + 0.9 + 1.6 * R).toBeCloseTo(18, 1);
    expect(treeShape(4, 6, false).h).toBeGreaterThanOrEqual(2);
  });
  it('只种在草地上；没有树的地方不补', () => {
    const mini = {
      version: 1,
      id: 't',
      name: 't',
      origin: { lat: 40, lon: 116 },
      bounds: { minX: -40, minZ: -40, maxX: 40, maxZ: 40 },
      buildings: [],
      areas: [],
      waterways: [],
      trees: [[5, 5]],
      roads: [
        {
          kind: 'major',
          width: 12,
          points: [
            [-40, 0],
            [40, 0],
          ],
        },
      ],
    };
    const f = (...v) => Float32Array.from(v),
      real = { count: 3, x: f(20, -20, 0), z: f(20, 0, 90), height: f(12, 12, 12), crown: f(4, 4, 4), mix: null };
    const { trees: planted, world } = buildWorld(mini, { trees: real });
    expect(planted).toHaveLength(1); // 第二棵在马路中间，第三棵在校园外
    expect(planted[0]).toMatchObject({ x: 20.5, z: 20.5 });
    expect(world.surfaceY(20, 20)).toBeGreaterThan(8);
  });
});
