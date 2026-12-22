import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { stickVector } from '../src/app/touchControls.js';
import { createGovernor } from '../src/app/quality.js';
import { ChunkMeshes, visibleGroups } from '../src/engine/chunkMeshes.js';
import { downsampleWorld, mergeRegion, REGION } from '../src/engine/lod.js';
import { meshChunk } from '../src/engine/mesher.js';
import { World } from '../src/engine/world.js';

describe('virtual stick', () => {
  it('ignores jitter, scales with travel and caps at 1', () => {
    expect(stickVector(3, -3, 50)).toMatchObject({ x: 0, z: 0 });
    const half = stickVector(0, -25, 50),
      full = stickVector(0, -200, 50);
    expect(half.z).toBeLessThan(0);
    expect(Math.abs(half.z)).toBeLessThan(1);
    expect(full.z).toBeCloseTo(-1);
    expect(full.ky).toBeCloseTo(-50); // 摇杆头不会跑出底盘
    const d = stickVector(80, 80, 50);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1);
  });
});

describe('quality governor', () => {
  /** fps(level) 决定每一档能跑多少帧，跑 seconds 秒 */
  const run = (fps, level, seconds, max = 4) => {
    const seen = [];
    const g = createGovernor({ level, max, onChange: (l) => seen.push(l) });
    for (let t = 0; t < seconds;) {
      const dt = 1 / fps(g.level);
      g.sample(dt);
      t += dt;
    }
    return { level: g.level, seen };
  };
  it('steps down until it is fast enough, then stays', () => {
    expect(run((l) => [60, 48, 36, 25, 15][l], 3, 60)).toEqual({ level: 1, seen: [2, 1] });
  });
  it('gives up when lowering does not help (30 fps low-power mode)', () => {
    expect(run(() => 30, 3, 60)).toEqual({ level: 3, seen: [2, 3] });
  });
  it('tries one level up on fast phones and backs off if that is too slow', () => {
    expect(run(() => 60, 3, 60)).toEqual({ level: 4, seen: [4] });
    expect(run((l) => (l === 4 ? 40 : 60), 3, 60)).toEqual({ level: 3, seen: [4, 3] });
  });
  it('ignores long pauses such as switching tabs', () => {
    const g = createGovernor({
      level: 3,
      max: 4,
      onChange: () => {
        throw new Error('should not change');
      },
    });
    for (let i = 0; i < 50; i++) g.sample(2);
    expect(g.level).toBe(3);
  });
});

describe('merged far regions and on-demand near chunks', () => {
  const S = 32;
  function sample() {
    const w = new World(S);
    for (let x = 0; x < S * 8; x++) for (let z = 0; z < S * 2; z++) w.set(x, 0, z, 2);
    for (let x = 0; x < S * 8; x += 16) w.set(x + 5, 1, 9, 82);
    const lod = downsampleWorld(w, 2),
      regions = new Map();
    for (const c of w.chunks.values()) {
      const rx = Math.floor(c.cx / REGION),
        rz = Math.floor(c.cz / REGION),
        k = `${rx},${rz}`;
      if (!regions.has(k)) regions.set(k, { rx, rz, parts: [] });
      regions.get(k).parts.push({
        key: `${c.cx},${c.cz}`,
        cx: c.cx,
        cz: c.cz,
        mesh: meshChunk(lod, lod.chunkAt(c.cx, c.cz), { ao: false }),
      });
    }
    return { w, regions: [...regions.values()] };
  }

  it('joins neighbouring ranges and skips hidden chunks', () => {
    const r = [
      { key: 'a', start: 0, count: 6 },
      { key: 'b', start: 6, count: 3 },
      { key: 'c', start: 9, count: 6 },
    ];
    expect(visibleGroups(r, () => true)).toEqual([{ start: 0, count: 15 }]);
    expect(visibleGroups(r, (k) => k !== 'b')).toEqual([
      { start: 0, count: 6 },
      { start: 9, count: 6 },
    ]);
  });

  it('keeps every triangle and places chunks side by side', () => {
    const { regions } = sample();
    const { rx, rz, parts } = regions[1];
    const { opaque } = mergeRegion(parts, rx, rz, S / 2);
    const total = parts.reduce((n, p) => n + p.mesh.opaque.index.length, 0);
    expect(opaque.index.length).toBe(total);
    expect(opaque.ranges.reduce((n, r) => n + r.count, 0)).toBe(total);
    let maxX = 0;
    for (let i = 0; i < opaque.position.length; i += 3) maxX = Math.max(maxX, opaque.position[i]);
    expect(maxX).toBe((S / 2) * REGION);
    expect(Math.max(...opaque.index)).toBeLessThan(opaque.position.length / 3);
  });

  it('shows each chunk exactly once and frees near meshes when far away', () => {
    const { w, regions } = sample();
    const mat = new THREE.MeshBasicMaterial();
    const cm = new ChunkMeshes(new THREE.Group(), { opaque: mat, transparent: mat }, { chunkSize: S, lodDistance: 60 });
    for (const { rx, rz, parts } of regions)
      cm.addRegion({ x: rx * REGION * S, z: rz * REGION * S, chunks: parts, far: mergeRegion(parts, rx, rz, S / 2) });
    const farKeys = () =>
      cm.regions.flatMap((r) =>
        r.meshes.flatMap(({ mesh, ranges }) =>
          ranges
            .filter(
              (a) =>
                mesh.visible && mesh.geometry.groups.some((g) => a.start >= g.start && a.start < g.start + g.count),
            )
            .map((a) => a.key),
        ),
      );
    const nearKeys = () => [...cm.entries.values()].filter((e) => e.near?.some((m) => m.visible)).map((e) => e.key);
    const check = () => {
      const all = [...farKeys(), ...nearKeys()];
      expect(all).toHaveLength(w.chunks.size);
      expect(new Set(all).size).toBe(w.chunks.size);
    };

    cm.updateLod(new THREE.Vector3(16, 5, 16), Infinity);
    expect(nearKeys()).toHaveLength(0); // 世界还没收齐，先全部用远景
    check();
    cm.setWorld(w);
    cm.updateLod(new THREE.Vector3(16, 5, 16), Infinity);
    expect(nearKeys()).toContain('0,0');
    expect(nearKeys()).not.toContain('7,0');
    check();
    // 进楼时临时换网格，出来后还原
    const undo = cm.swapNear('0,0', meshChunk(w, w.chunkAt(0, 0)));
    check();
    undo();
    check();
    cm.updateLod(new THREE.Vector3(240, 5, 16), Infinity);
    expect(cm.entries.get('0,0').near).toBeNull();
    expect(nearKeys()).toContain('7,0');
    check();
    cm.clear();
    expect(cm.group.children).toHaveLength(0);
  });
});
