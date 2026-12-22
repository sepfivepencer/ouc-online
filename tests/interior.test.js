import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildWorld } from '../src/engine/buildWorld.js';
import { planInterior } from '../src/interior/plan.js';
import { applyEdits, withColliders } from '../src/interior/interior.js';
import { placeScenery, guessKind } from '../src/engine/scenery.js';
import { seaDistance } from '../src/engine/coast.js';
import { isSolid, typeName } from '../src/engine/palette.js';

const root = new URL('..', import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

function school(id) {
  const campus = json(`data/schools/${id}/campus.json`),
    surroundings = json(`data/schools/${id}/surroundings.json`);
  const landmarks = json(`data/landmarks/${id}/manifest.json`).landmarks.map((entry) => {
    const b = readFileSync(new URL(`data/landmarks/${id}/${entry.file}`, root));
    return { entry, buffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  });
  return { campus, surroundings, result: buildWorld(campus, { landmarks, surroundings }) };
}

let ouc;
beforeAll(() => {
  ouc = school('ouc-west');
});
const target = (name) => {
  const l = ouc.result.landmarks.find((x) => x.name === name);
  return [
    { id: l.id, name, kind: guessKind(name), box: l.box, heading: l.heading },
    { x: (l.box.x0 + l.box.x1) / 2, z: l.box.z1 + 2 },
  ];
};

/** 从入口出发按“能走、能上一格台阶”扩散，返回走得到的格子 */
function walk(world, e) {
  const seen = new Set(),
    q = [[Math.floor(e.x), e.y, Math.floor(e.z)]];
  const ok = (x, y, z) =>
    !isSolid(world.get(x, y, z)) && !isSolid(world.get(x, y + 1, z)) && isSolid(world.get(x, y - 1, z));
  while (q.length) {
    const [x, y, z] = q.pop();
    const k = `${x},${y},${z}`;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      for (const dy of [0, 1, -1]) if (ok(x + dx, y + dy, z + dz)) q.push([x + dx, y + dy, z + dz]);
  }
  return seen;
}

describe('室内', () => {
  it('海大每栋地标都能进', () => {
    for (const l of ouc.result.landmarks)
      expect(planInterior(ouc.result.world, ...target(l.name)), l.name).not.toBeNull();
  });
  it.each(['听海苑3号楼', '信息南楼', '学习综合体（图书馆）'])(
    '%s：每层都能走到，走不出外墙，出来后世界还原',
    (name) => {
      const { world } = ouc.result;
      const [b, from] = target(name);
      const plan = planInterior(world, b, from);
      const before = [...world.chunks.values()].map((c) => c.data);
      const copies = before.map((d) => d.slice());
      const patch = applyEdits(world, plan.edits);
      const seen = walk(world, plan.entry);
      for (const lv of plan.levels) {
        const n = [...seen].filter((k) => Number(k.split(',')[1]) === lv.floorY).length;
        expect(n, `${lv.floorY} 层`).toBeGreaterThan(lv.count * 0.5);
      }
      for (const k of seen) {
        const [x, , z] = k.split(',').map(Number);
        expect(x >= b.box.x0 && x <= b.box.x1 && z >= b.box.z0 && z <= b.box.z1).toBe(true);
      }
      patch.restore();
      [...world.chunks.values()].forEach((c, i) =>
        expect(Buffer.compare(Buffer.from(c.data), Buffer.from(copies[i]))).toBe(0),
      );
    },
  );
  it('不同用途摆不同家具', () => {
    const types = (name) => new Set(planInterior(ouc.result.world, ...target(name)).items.map((i) => i.type));
    expect(types('学习综合体（图书馆）').has('bookshelf')).toBe(true);
    expect(types('食工楼').has('blackboard')).toBe(true);
    expect(types('听海苑1号楼').has('bunk')).toBe(true);
    expect(types('听海餐厅').has('diningTable')).toBe(true);
  });
  it('家具只影响碰撞，不改世界', () => {
    const w = withColliders({ get: () => 0 }, new Set(['1,1,1']));
    expect(isSolid(w.get(1, 1, 1))).toBe(true);
    expect(w.get(2, 1, 1)).toBe(0);
  });
  it('太小或不存在的楼返回 null', () => {
    expect(
      planInterior(
        ouc.result.world,
        { id: 'x', kind: 'other', box: { x0: 300, z0: 300, x1: 303, z1: 303 } },
        { x: 300, z: 300 },
      ),
    ).toBeNull();
  });
});

describe('外围和小物件', () => {
  it('海在东边，海里没有地面，岸边是沙滩', () => {
    const { coast } = ouc.surroundings;
    expect(seaDistance(coast, 0, 0)).toBeGreaterThan(400);
    expect(seaDistance(coast, 900, 0)).toBeLessThan(-300);
    const { world, bounds } = ouc.result;
    let sea = 0;
    for (let z = bounds.z0; z <= bounds.z1; z++)
      for (let x = 440; x <= bounds.x1; x++)
        if (seaDistance(coast, x + 0.5, z + 0.5) < 0) {
          sea++;
          expect(world.get(x, 0, z)).toBe(0);
        }
    expect(sea).toBeGreaterThan(0);
  });
  it('小物件不会放进建筑或马路里，而且每次一样', () => {
    const args = {
      campus: ouc.campus,
      world: ouc.result.world,
      result: ouc.result,
      voxelSize: 1,
      surroundings: ouc.surroundings,
    };
    const a = placeScenery(args);
    expect(a).toEqual(placeScenery(args));
    const lamps = a.filter((i) => i.type === 'lamp' || i.type === 'bench');
    expect(lamps.length).toBeGreaterThan(50);
    for (const i of lamps) {
      const x = Math.floor(i.x),
        z = Math.floor(i.z);
      expect(ouc.result.world.get(x, 1, z)).toBe(0);
      expect(['grass', 'paving']).toContain(typeName(ouc.result.world.get(x, 0, z)));
    }
  });
  it('清华：荷塘有荷花，百年银杏林是银杏', () => {
    const t = school('tsinghua');
    const items = placeScenery({
      campus: t.campus,
      world: t.result.world,
      result: t.result,
      voxelSize: 1,
      surroundings: t.surroundings,
    });
    expect(items.filter((i) => i.type === 'lotus').length).toBeGreaterThan(20);
    let ginkgo = 0;
    for (let z = -700; z < -630; z++)
      for (let x = -600; x < -500; x++)
        if ([201, 203].includes(t.result.world.get(x, t.result.world.surfaceY(x, z), z))) ginkgo++;
    expect(ginkgo).toBeGreaterThan(100);
  });
});
