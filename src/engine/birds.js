// 会动的鸟：在地上找食、停在树上、浮在水面、沿海盘旋。人走近会惊飞。只在焦点周围活动，走远了换到新地方。
import * as THREE from 'three';
import { birdGeometry } from './birdModels.js';
import { typeName } from './palette.js';
import { mulberry32 } from './rng.js';
import { pickSpecies } from './voxelize.js';

const RANGE = 95; // 陆地上的鸟离焦点最远多少米
const SCARE = 6.5; // 走到多近会飞走
const { lerp, clamp } = THREE.MathUtils;

/**
 * @param {THREE.Object3D} parent @param {THREE.Material} material
 * @param {{birds:Array<{name:string, latin:string, weight:number, look:object}>, world:object, areas:object[], voxelSize:number, smooth:boolean, count:number, seed:number,
 *          shore?:((along:number, off:number)=>{x:number,y:number,z:number})|null}} p
 *   shore：沿海岸线的点（along 是离校园最近处沿岸的米数，off 是离水边线多远，正数朝海）；没有海时为 null
 */
export function createBirds(
  parent,
  material,
  { birds, world, areas, voxelSize: s, smooth, count, seed, shore = null },
) {
  const group = new THREE.Group();
  group.name = 'birds';
  parent.add(group);
  const rng = mulberry32(seed),
    R = (a, b) => a + rng() * (b - a);
  const ground = (x, z) => typeName(world.get(Math.floor(x), 0, Math.floor(z)));
  const open = (x, z) => world.surfaceY(Math.floor(x), Math.floor(z)) === 0;

  // 水面上的点，给鸭子和岸边的鹭用
  const ponds = [];
  for (const a of areas) {
    if (a.kind !== 'water') continue;
    const xs = a.polygon.map((p) => p[0] / s),
      zs = a.polygon.map((p) => p[1] / s);
    for (let k = 0; k < 60 && ponds.length < 400; k++) {
      const x = R(Math.min(...xs), Math.max(...xs)),
        z = R(Math.min(...zs), Math.max(...zs));
      if (ground(x, z) === 'water') ponds.push([x, z]);
    }
  }

  // ---- 挑今天出现的种类，分配数量 ----
  const plan = [];
  const choose = (habits, kinds, total) => {
    const pool = Object.fromEntries(birds.filter((b) => habits.includes(b.look.habit)).map((b) => [b.latin, b.weight]));
    const names = [];
    while (names.length < kinds && Object.keys(pool).length) {
      const n = pickSpecies(pool, rng());
      names.push(n);
      delete pool[n];
    }
    names.forEach((latin, i) => {
      const n = Math.max(1, Math.round((total / names.length) * (1.25 - (i / names.length) * 0.5)));
      plan.push({ bird: birds.find((b) => b.latin === latin), n });
    });
  };
  const few = count < 24; // 手机上少几种，省绘制次数
  choose(['ground'], few ? 2 : 4, count * 0.4);
  choose(['tree'], few ? 1 : 3, count * 0.2);
  if (ponds.length) choose(['swim'], few ? 1 : 3, count * 0.24);
  if (shore || ponds.length) choose(['shore'], few ? 1 : 2, count * 0.1);
  if (shore) choose(['sea'], few ? 1 : 2, count * 0.4);
  choose(['air'], 1, count * 0.14);
  choose(['soar'], 1, 1);

  const flocks = plan.map(({ bird, n }) => {
    const g = birdGeometry(bird.look, smooth),
      scale = (0.13 + bird.look.size * 1.02) / s;
    const mesh = (geo) => {
      const m = new THREE.InstancedMesh(geo, material, n);
      m.frustumCulled = false;
      m.castShadow = !few;
      group.add(m);
      return m;
    };
    return { bird, g, scale, parts: [mesh(g.body), mesh(g.left), mesh(g.right)], n };
  });
  const list = flocks.flatMap((f) =>
    Array.from({ length: f.n }, (_, i) => ({
      f,
      i,
      habit: f.bird.look.habit,
      name: f.bird.name,
      pos: new THREE.Vector3(0, -99, 0),
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      yaw: R(0, 6.28),
      pitch: 0,
      roll: 0,
      state: 'new',
      t: 0,
      wait: 0,
      flap: 0,
      phase: R(0, 6.28),
      k: R(0.85, 1.15),
      seed: rng(),
    })),
  );

  /** 在 (cx, cz) 周围 min~max 米找一个落脚点 */
  function spot(b, cx, cz, min, max, out) {
    if (b.habit === 'swim' || (b.habit === 'shore' && !shore)) {
      const near = ponds.filter((p) => Math.hypot(p[0] - cx, p[1] - cz) < 160),
        pool = near.length ? near : ponds;
      const p = pool[Math.floor(rng() * pool.length)];
      if (b.habit === 'swim') return out.set(p[0], 1 - (smooth ? 0.05 : 0.02), p[1]);
      for (let a = rng() * 6.28, d = 1; d < 60; d++) {
        // 往外走到岸边
        const x = p[0] + Math.cos(a) * d,
          z = p[1] + Math.sin(a) * d;
        if (ground(x, z) !== 'water') return out.set(x - Math.cos(a) * 0.6, 1, z - Math.sin(a) * 0.6);
      }
      return out.set(p[0], 1, p[1]);
    }
    if (b.habit === 'shore') {
      const q = shore(R(-260, 260), R(-4, 0.4));
      return out.set(q.x / s, q.y / s, q.z / s);
    }
    let backup = null;
    for (let tries = 0; tries < 26; tries++) {
      const a = rng() * 6.28,
        d = R(min, max),
        x = cx + Math.cos(a) * d,
        z = cz + Math.sin(a) * d,
        y = world.surfaceY(Math.floor(x), Math.floor(z));
      if (y < 0) continue;
      const top = typeName(world.get(Math.floor(x), y, Math.floor(z)));
      if (b.habit === 'tree' ? top === 'foliage' && y < 14 : y === 0 && (top === 'grass' || top === 'paving'))
        return out.set(x, y + (b.habit === 'tree' ? 0.7 : 1), z);
      if (top !== 'water' && y < 30) backup = [x, y + 1, z];
    }
    return backup ? out.set(...backup) : out.set(cx + max, 1, cz + max);
  }

  const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
  function takeOff(b, focus, away) {
    b.state = 'fly';
    b.t = 0;
    b.from.copy(b.pos);
    spot(
      b,
      away ? b.pos.x + (b.pos.x - focus.x) * 2 : focus.x,
      away ? b.pos.z + (b.pos.z - focus.z) * 2 : focus.z,
      14,
      48,
      b.to,
    );
    b.dur = Math.max(1.4, b.from.distanceTo(b.to) / (7.5 * b.k));
    b.arc = clamp(b.from.distanceTo(b.to) * 0.22, 2, 11);
  }

  function step(b, dt, time, focus) {
    const d = Math.hypot(b.pos.x - focus.x, b.pos.z - focus.z),
      low = focus.y < 12;
    if (b.habit === 'sea') {
      // 沿岸盘旋
      const c = shore((b.seed - 0.5) * 460, -30 + ((b.i * 37) % 130)),
        rad = 14 + ((b.i * 53) % 42),
        sp = (0.16 + b.seed * 0.16) * (b.i % 2 ? 1 : -1),
        a = time * sp + b.phase;
      b.pos.set(
        (c.x + Math.cos(a) * rad) / s,
        (11 + ((b.i * 29) % 26) + Math.sin(time * 0.5 + b.i) * 2) / s,
        (c.z + Math.sin(a) * rad * 0.7) / s,
      );
      b.yaw = Math.atan2(-Math.sin(a) * Math.sign(sp), Math.cos(a) * 0.7 * Math.sign(sp));
      b.roll = Math.sign(sp) * 0.28;
      b.pitch = 0;
      b.flap = Math.sin(time * 7 + b.i) * 0.5 * Math.max(0, Math.sin(time * 0.6 + b.i * 2)) + 0.12;
      return;
    }
    if (b.habit === 'soar' || b.habit === 'air') {
      const soar = b.habit === 'soar',
        sp = soar ? 0.11 : 0.62 + b.seed * 0.3,
        a = time * sp * b.k + b.phase,
        rad = soar ? 95 : 16 + b.seed * 20;
      if (b.state === 'new' || d > 220) {
        b.state = 'loop';
        b.from.set(focus.x + R(-60, 60), 0, focus.z + R(-60, 60));
      }
      const x = b.from.x + Math.cos(a) * rad,
        z = b.from.z + (soar ? Math.sin(a) : Math.sin(a * 2) * 0.6) * rad,
        y = soar ? 78 + Math.sin(time * 0.05) * 10 : 9 + Math.sin(a * 1.3 + b.i) * 5 + b.seed * 9;
      b.yaw = Math.atan2(x - b.pos.x, z - b.pos.z);
      b.pos.set(x, y, z);
      b.roll = soar ? 0.2 : Math.sin(a * 2) * 0.6;
      b.flap = soar ? 0.1 : Math.sin(time * 15 * b.k + b.i) * 0.6 * Math.max(0.1, Math.sin(time * 1.1 + b.i));
      return;
    }
    if (
      b.state === 'new' ||
      (d > RANGE * 1.5 && b.habit !== 'swim' && b.habit !== 'shore') ||
      (b.habit === 'swim' && b.state !== 'fly' && d > 260 && rng() < 0.01)
    ) {
      spot(b, focus.x, focus.z, 10, RANGE * 0.7, b.pos);
      b.state = 'rest';
      b.wait = R(0.5, 6);
      b.roll = 0;
    }
    if (b.state === 'fly') {
      b.t += dt / b.dur;
      const t = Math.min(1, b.t),
        e = t * t * (3 - 2 * t);
      const x = lerp(b.from.x, b.to.x, e),
        z = lerp(b.from.z, b.to.z, e),
        y = lerp(b.from.y, b.to.y, e) + Math.sin(Math.PI * t) * b.arc;
      b.yaw = turn(b.yaw, Math.atan2(b.to.x - b.from.x, b.to.z - b.from.z), 1 - Math.exp(-dt * 7));
      b.pitch = clamp((b.pos.y - y) / Math.max(0.05, Math.hypot(x - b.pos.x, z - b.pos.z)), -0.6, 0.5) * 0.7;
      b.pos.set(x, y, z);
      b.flap = Math.sin(time * 17 * b.k + b.phase) * 0.85;
      if (t >= 1) {
        b.state = 'rest';
        b.wait = R(1, 5);
        b.pitch = 0;
      }
      return;
    }
    if (b.habit === 'swim') {
      const near = low && d < 7;
      if (near) b.yaw = turn(b.yaw, Math.atan2(b.pos.x - focus.x, b.pos.z - focus.z), dt * 3);
      const v = (near ? 1.1 : 0.32 + Math.sin(time * 0.3 + b.phase) * 0.2) * b.k * dt,
        x = b.pos.x + Math.sin(b.yaw) * v,
        z = b.pos.z + Math.cos(b.yaw) * v;
      if (ground(x + Math.sin(b.yaw) * 1.2, z + Math.cos(b.yaw) * 1.2) === 'water') {
        b.pos.x = x;
        b.pos.z = z;
        b.yaw += Math.sin(time * 0.2 + b.phase * 3) * dt * 0.25;
      } else b.yaw += dt * 1.8;
      b.pitch = Math.sin(time * 1.7 + b.phase) * 0.03;
      b.flap = -1;
      return;
    }
    // 停着：啄食、跳两步、左右看
    if (low && d < SCARE * b.k && Math.abs(b.pos.y - focus.y) < 6) {
      takeOff(b, focus, true);
      return;
    }
    b.wait -= dt;
    b.flap = -1;
    b.pitch =
      b.habit === 'tree'
        ? Math.sin(time * 0.9 + b.phase) * 0.08
        : Math.max(0, Math.sin(time * 2.1 * b.k + b.phase * 3)) ** 8 * 0.75;
    if (b.hop > 0) {
      b.hop -= dt;
      b.pos.x += Math.sin(b.yaw) * dt * 1.1;
      b.pos.z += Math.cos(b.yaw) * dt * 1.1;
      b.pos.y = b.floor + Math.max(0, Math.sin((b.hop / 0.28) * Math.PI)) * 0.07;
      if (b.hop <= 0) b.pos.y = b.floor;
    } else if (b.wait <= 0) {
      const r = rng();
      if (r < (b.habit === 'tree' ? 0.25 : 0.05)) takeOff(b, focus, false);
      else {
        b.yaw += R(-1.2, 1.2);
        b.wait = R(0.7, b.habit === 'tree' ? 8 : 3.2);
        const x = b.pos.x + Math.sin(b.yaw) * 0.6,
          z = b.pos.z + Math.cos(b.yaw) * 0.6;
        if (b.habit !== 'tree' && (b.habit === 'shore' || open(x, z))) {
          b.hop = 0.28;
          b.floor = b.pos.y;
        }
      }
    }
  }

  const M = new THREE.Matrix4(),
    W = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(0, 0, 0, 'YXZ'),
    P = new THREE.Vector3(),
    S = new THREE.Vector3(),
    ONE = new THREE.Vector3(1, 1, 1);
  let time = 0;
  return {
    group,
    /** 今天出现的种类 */
    names: [...new Set(plan.map((p) => p.bird.name))],
    /** @param {THREE.Vector3} focus 人或鸟瞰焦点的位置 @param {{night:number, rain:number}} env */
    update(dt, focus, { night = 0, rain = 0 } = {}) {
      time += dt;
      const awake = clamp(1.15 - night * 1.1 - rain * 0.7, 0.04, 1); // 夜里和大雨天大多躲起来
      for (const b of list) {
        step(b, dt, time, focus);
        const hide = b.seed > awake,
          { scale, parts, g } = b.f;
        S.setScalar(hide ? 0 : scale * b.k);
        M.compose(b.pos, Q.setFromEuler(E.set(b.pitch, b.yaw, b.roll)), S);
        parts[0].setMatrixAt(b.i, M);
        // 收翅：贴着身体朝后；飞行：上下扇
        for (const [k, side] of [
          [1, 1],
          [2, -1],
        ]) {
          const [sx, sy, sz] = g.shoulder;
          if (b.flap === -1)
            W.compose(
              P.set(sx * side * 1.1, sy - 0.03, sz),
              Q.setFromEuler(E.set(1.72, side * 1.82, 0)),
              S.set(0.66, 1, 0.72),
            );
          else W.compose(P.set(sx * side * 0.6, sy, sz), Q.setFromEuler(E.set(0, 0, side * b.flap)), ONE);
          parts[k].setMatrixAt(b.i, W.premultiply(M));
        }
      }
      for (const f of flocks) for (const m of f.parts) m.instanceMatrix.needsUpdate = true;
      this.awake = awake;
    },
    awake: 1,
    /** 离 p 最近、看得清的鸟（max 米内） @returns {{name:string, pos:THREE.Vector3}|null} */
    nearest(p, max = 13) {
      let best = null,
        bd = max;
      for (const b of list) {
        if (b.seed > this.awake) continue;
        const d = b.pos.distanceTo(p);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      return best;
    },
    dispose() {
      for (const f of flocks) {
        for (const m of f.parts) m.dispose();
        f.g.body.dispose();
        f.g.left.dispose();
        f.g.right.dispose();
      }
      group.removeFromParent();
    },
  };
}
