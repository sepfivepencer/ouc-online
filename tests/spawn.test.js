import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { scatter, startPoint } from '../src/app/spawn.js';
import { validateManifest } from '../src/landmarks/manifest.js';
import { createProjection } from '../src/data/projection.js';
import { World } from '../src/engine/world.js';
import { idx } from '../src/engine/palette.js';

const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const origin = { lat: 36, lon: 120 };
const config = { voxelSize: 1 };

/** 一片铺装地面 */
function plaza(size = 40) {
  const w = new World(32);
  for (let z = -size; z <= size; z++) for (let x = -size; x <= size; x++) w.set(x, 0, z, idx('paving', 1));
  return w;
}
const at = (x, z, facing) => ({ ...createProjection(origin).toLatLon(x, z), facing });

describe('spawn point', () => {
  it('uses the spot and direction from the manifest', () => {
    const view = { world: plaza(), campus: { origin }, config, result: { landmarks: [], bounds: {} } };
    const west = startPoint({ ...view, spawn: at(20.5, -10.5, 270) });
    expect(west.x).toBeCloseTo(20.5);
    expect(west.z).toBeCloseTo(-10.5);
    expect(Math.sin(west.yaw)).toBeCloseTo(-1); // 朝西 = -x
    expect(Math.cos(startPoint({ ...view, spawn: at(0, 0, 0) }).yaw)).toBeCloseTo(-1); // 朝北 = -z
  });

  it('moves to the nearest free spot when something stands there', () => {
    const world = plaza();
    for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) world.set(x, 1, z, idx('wall', 0));
    const p = startPoint({
      world,
      campus: { origin },
      config,
      result: { landmarks: [], bounds: {} },
      spawn: at(0, 0, 0),
    });
    expect(world.get(Math.floor(p.x), 1, Math.floor(p.z))).toBe(0);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(8);
  });

  it('falls back to the south side of the first landmark, then to the campus centre', () => {
    const view = { world: plaza(), campus: { origin }, config, spawn: null };
    const lm = startPoint({ ...view, result: { landmarks: [{ anchor: { x: 5 }, box: { z1: 10 } }], bounds: {} } });
    expect(lm).toEqual({ x: 5.5, z: 14.5, yaw: Math.PI });
    const mid = startPoint({ ...view, result: { landmarks: [], bounds: { x0: -10, x1: 20, z0: 0, z1: 8 } } });
    expect(mid).toEqual({ x: 5.5, z: 4.5, yaw: Math.PI });
  });

  it('spreads people out by a few steps, but never into a wall', () => {
    const world = plaza();
    const start = { x: 0.5, z: 0.5, yaw: 1 };
    const spots = [0, 0.3, 0.6, 0.9].map((v) => scatter(world, start, () => v));
    for (const p of spots) {
      expect(Math.hypot(p.x - 0.5, p.z - 0.5)).toBeGreaterThanOrEqual(1.5);
      expect(Math.hypot(p.x - 0.5, p.z - 0.5)).toBeLessThanOrEqual(4.5);
      expect(p.yaw).toBe(1);
    }
    expect(new Set(spots.map((p) => p.x)).size).toBe(4);
    for (let z = -9; z <= 9; z++)
      for (let x = -9; x <= 9; x++) if (x || z) for (let y = 1; y < 9; y++) world.set(x, y, z, idx('wall', 0));
    expect(scatter(world, start)).toBe(start);
  });

  it('rejects an incomplete spawn', () => {
    const m = json('data/landmarks/ouc-west/manifest.json');
    expect(m.spawn).toBeTruthy();
    expect(validateManifest(m)).toEqual([]);
    expect(validateManifest({ ...m, spawn: { lat: 1, lon: 2 } })).not.toEqual([]);
  });
});
