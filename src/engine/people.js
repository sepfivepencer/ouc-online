// 路上的行人：数量跟着作息变（课间多、上课时少、假期很少），下雨打伞。只在焦点周围一圈活动。
import * as THREE from 'three';
import { personGeometry, LOOKS, HIP, SHOULDER } from './peopleModels.js';
import { createWalkways } from '../life/walkways.js';
import { isSolid } from './palette.js';
import { mulberry32 } from './rng.js';

const RANGE = 105; // 离焦点最远多少格
const QUIET = 38; // 比这远才增减人，免得在眼前凭空出现或消失

/**
 * @param {{campus:object, world:object, bounds:object, voxelSize:number, smooth:boolean, count:number, cold:boolean, seed:number}} p count：人流最大时的人数；cold：穿冬装
 */
export function createPeople(parent, material, { campus, world, bounds: B, voxelSize: s, smooth, count, cold, seed }) {
  const group = new THREE.Group();
  group.name = 'people';
  parent.add(group);
  const ways = createWalkways(campus.roads, s, (x, z) => x > B.x0 + 2 && x < B.x1 - 2 && z > B.z0 + 2 && z < B.z1 - 2);
  const rng = mulberry32(seed),
    looks = Math.min(LOOKS, Math.max(3, Math.ceil(count / 8)));
  const kits = Array.from({ length: looks }, (_, i) => {
    const g = personGeometry(i, cold, smooth),
      n = Math.ceil(count / looks);
    const mesh = (geo, k) => {
      const m = new THREE.InstancedMesh(geo, material, n * k);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      group.add(m);
      return m;
    };
    return { g, body: mesh(g.body, 1), arm: mesh(g.arm, 2), leg: mesh(g.leg, 2), umbrella: mesh(g.umbrella, 1) };
  });
  const people = ways.samples.length
    ? Array.from({ length: count }, (_, i) => ({
        kit: kits[i % looks],
        on: false,
        line: 0,
        d: 0,
        dir: 1,
        side: 0,
        pos: new THREE.Vector3(),
        yaw: 0,
        step: rng() * 6,
        size: 0.93 + rng() * 0.13,
        pace: 1.15 + rng() * 0.35,
        mate: i % 3 === 1 ? i - 1 : -1, // 三个人里有一对结伴走
      }))
    : [];

  /** 焦点周围挑一段路：离目的地（食堂、教学楼）近的更容易选中 */
  function spawn(p, focus, near, goals) {
    let best = null,
      bs = Infinity;
    for (let k = 0, found = 0; k < 160 && found < 5; k++) {
      const q = ways.samples[Math.floor(rng() * ways.samples.length)],
        d = Math.hypot(q.x - focus.x, q.z - focus.z);
      if (d > RANGE * 0.92 || d < near) continue;
      found++;
      let score = rng() * 50;
      if (goals.length) score += Math.min(...goals.map((g) => Math.hypot(g.x - q.x, g.z - q.z)), 160);
      if (score < bs) {
        bs = score;
        best = q;
      }
    }
    if (!best) return false;
    const l = ways.lines[best.n];
    Object.assign(p, { on: true, line: best.n, d: best.d, dir: rng() < 0.5 ? 1 : -1 });
    p.lane = rng();
    aim(p, l);
    p.pos.set(p.tx, 1, p.tz);
    return true;
  }
  /** 应该走在哪：小路走在路面上，车行道走两边的人行道 */
  function aim(p, l) {
    const [x, z, dx, dz] = ways.place(p.line, p.d),
      street = l.kind === 'major' || l.kind === 'minor';
    let off = street ? (l.half + 0.9 / s) * (p.lane < 0.5 ? 1 : -1) : (p.lane - 0.5) * l.half * 1.3;
    if (isSolid(world.get(Math.floor(x - dz * off), 1, Math.floor(z + dx * off)))) off *= 0.55; // 前面有树、有墙就靠里走
    p.tx = x - dz * off;
    p.tz = z + dx * off;
    p.ax = dx * p.dir;
    p.az = dz * p.dir;
  }

  const M = new THREE.Matrix4(),
    W = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    P = new THREE.Vector3(),
    S = new THREE.Vector3(),
    ONE = new THREE.Vector3(1, 1, 1);
  let first = true;
  return {
    group,
    get count() {
      return people.filter((p) => p.on).length;
    },
    /**
     * @param {THREE.Vector3} focus
     * @param {{crowd:number, rain:number, hurry?:boolean, goals?:Array<{x:number,z:number}>}} o crowd 0-1；goals：这会儿大家往哪去
     */
    update(dt, focus, { crowd, rain, hurry = false, goals = [] }) {
      const want = Math.round(people.length * crowd * (1 - Math.min(0.5, rain * 0.6)));
      const near = goals.filter((g) => Math.hypot(g.x - focus.x, g.z - focus.z) < RANGE + 60);
      for (const k of kits) for (const m of [k.body, k.arm, k.leg, k.umbrella]) m.count = 0;
      people.forEach((p, i) => {
        const d = p.on ? Math.hypot(p.pos.x - focus.x, p.pos.z - focus.z) : 1e9;
        const mate = p.mate >= 0 ? people[p.mate] : null;
        if (p.on && (d > RANGE || (i >= want && d > QUIET) || (mate && !mate.on))) p.on = false;
        if (!p.on) {
          if (i >= want) return;
          if (mate) {
            if (!mate.on) return;
            p.on = true;
            p.pos.copy(mate.pos);
          } else if (!spawn(p, focus, first ? 5 : QUIET, near)) return;
        }
        const speed = (p.pace * (hurry ? 1.25 : 1) * (rain > 0.3 ? 1.15 : 1)) / s;
        if (mate) {
          // 并排走在同伴旁边
          p.tx = mate.pos.x + (Math.cos(mate.yaw) * 0.62) / s;
          p.tz = mate.pos.z - (Math.sin(mate.yaw) * 0.62) / s;
          p.step = mate.step + 0.4;
        } else {
          ways.advance(p, speed * dt, rng);
          aim(p, ways.lines[p.line]);
        }
        const k = 1 - Math.exp(-dt * 3),
          ox = p.pos.x,
          oz = p.pos.z;
        p.pos.x += (p.tx - p.pos.x) * k;
        p.pos.z += (p.tz - p.pos.z) * k;
        // 给玩家让路
        if (focus.y < 6 && d < 1.1) {
          const push = (1.1 - d) * dt * 3;
          p.pos.x += ((p.pos.x - focus.x) / Math.max(0.1, d)) * push;
          p.pos.z += ((p.pos.z - focus.z) / Math.max(0.1, d)) * push;
        }
        const moved = Math.hypot(p.pos.x - ox, p.pos.z - oz);
        if (moved > 1e-4) {
          const a = Math.atan2(p.pos.x - ox, p.pos.z - oz);
          p.yaw += Math.atan2(Math.sin(a - p.yaw), Math.cos(a - p.yaw)) * (1 - Math.exp(-dt * 6));
        }
        if (!mate) p.step += moved * s * 3.9;
        const swing = Math.sin(p.step) * 0.5,
          wet = rain > 0.15,
          { kit } = p;
        M.compose(
          P.set(p.pos.x, 1 + Math.abs(Math.cos(p.step)) * 0.025, p.pos.z),
          Q.setFromEuler(E.set(0, p.yaw, 0)),
          S.setScalar(p.size / s),
        );
        kit.body.setMatrixAt(kit.body.count++, M);
        for (const side of [1, -1]) {
          W.compose(P.set(HIP[0] * side, HIP[1], 0), Q.setFromEuler(E.set(swing * side, 0, 0)), ONE).premultiply(M);
          kit.leg.setMatrixAt(kit.leg.count++, W);
          const hold = wet && side === 1;
          W.compose(
            P.set(SHOULDER[0] * side, SHOULDER[1], 0),
            Q.setFromEuler(E.set(hold ? -1.25 : -swing * side * 0.75, 0, side * (hold ? -0.25 : 0.1))),
            ONE,
          ).premultiply(M);
          kit.arm.setMatrixAt(kit.arm.count++, W);
        }
        if (wet)
          kit.umbrella.setMatrixAt(
            kit.umbrella.count++,
            W.compose(P.set(0.16, 0, 0.3), Q.identity(), ONE).premultiply(M),
          );
      });
      first = false;
      for (const k of kits)
        for (const m of [k.body, k.arm, k.leg, k.umbrella]) {
          m.visible = m.count > 0;
          m.instanceMatrix.needsUpdate = true;
        }
    },
    dispose() {
      for (const k of kits) {
        for (const m of [k.body, k.arm, k.leg, k.umbrella]) m.dispose();
        for (const g of Object.values(k.g)) g.dispose();
      }
      group.removeFromParent();
    },
  };
}
