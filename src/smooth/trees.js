// 树：树冠由几团圆球状的叶簇组成，近处叶簇外面贴一层叶片，法线取球面方向，光影柔和蓬松。
// 近处用完整的树，远处按 128 米一块换成简化的球团，三角形比方块树还少。
import * as THREE from 'three';
import { createFoliageMaterial, createTreeDepthMaterial } from './foliageMaterial.js';

const KIND = { plain: 0, ginkgo: 1, blossom: 2, evergreen: 3 };
const PART = { leaf: 0, core: 1, bark: 2, twig: 3 }; // twig：树冠里的枝条，平时被叶子挡住，落叶后才画
const TILE = 128;

const rand = (seed) => {
  let a = seed * 7919 + 13;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
};

function builder() {
  const pos = [],
    nrm = [],
    uv = [],
    part = [],
    index = [];
  const push = (p, n, u, k) => {
    pos.push(...p);
    nrm.push(...n);
    uv.push(...u);
    part.push(...k);
    return pos.length / 3 - 1;
  };
  return {
    push,
    /** 一片叶簇面片：中心 c，朝向 n，光照法线 ln */
    card(c, n, ln, size, spin, shade) {
      const N = new THREE.Vector3(...n).normalize();
      const T = new THREE.Vector3(0, 1, 0).cross(N);
      if (T.lengthSq() < 0.01) T.set(1, 0, 0);
      T.normalize().applyAxisAngle(N, spin);
      const B = N.clone().cross(T),
        h = size / 2;
      const at = (a, b) => [
        c[0] + (T.x * a + B.x * b) * h,
        c[1] + (T.y * a + B.y * b) * h,
        c[2] + (T.z * a + B.z * b) * h,
      ];
      const k = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => push(at(a, b), ln, [(a + 1) / 2, (b + 1) / 2], [PART.leaf, shade]));
      index.push(k[0], k[1], k[2], k[0], k[2], k[3]);
    },
    /** 球团：detail 0 = 20 面，1 = 80 面；法线偏向整个树冠的球面方向 */
    blob(c, r, detail, shade, squash = 1, lumpy = 0) {
      const g = new THREE.IcosahedronGeometry(1, detail),
        p = g.attributes.position;
      const seen = new Map();
      for (let i = 0; i < p.count; i++) {
        const v = [p.getX(i), p.getY(i), p.getZ(i)],
          key = v.map((x) => x.toFixed(3)).join();
        if (!seen.has(key)) {
          const k = 1 + lumpy * Math.sin(v[0] * 5 + c[0] * 9) * Math.sin(v[1] * 6 + 1) * Math.sin(v[2] * 5 + c[2] * 7);
          const q = [c[0] + v[0] * r * k, c[1] + v[1] * r * k * squash, c[2] + v[2] * r * k];
          const n = new THREE.Vector3(v[0] + q[0] * 0.6, v[1] + q[1] * 0.6 + 0.1, v[2] + q[2] * 0.6).normalize();
          seen.set(key, push(q, n.toArray(), [0.5, 0.5], [PART.core, shade]));
        }
        index.push(seen.get(key));
      }
      g.dispose();
    },
    /** 树干 / 树枝；y 以树干高度为单位 */
    trunk(rings, sides) {
      let prev = null;
      for (const [y, r, x, z] of rings) {
        const row = [];
        for (let k = 0; k <= sides; k++) {
          const a = (k / sides) * 6.28319;
          row.push(
            push(
              [x + Math.sin(a) * r, y, z + Math.cos(a) * r],
              [Math.sin(a), 0.15, Math.cos(a)],
              [k / sides, y],
              [PART.bark, y],
            ),
          );
        }
        if (prev)
          for (let k = 0; k < sides; k++) index.push(prev[k], prev[k + 1], row[k + 1], prev[k], row[k + 1], row[k]);
        prev = row;
      }
    },
    /** 树冠里的一根枝条，从 a 到 b 逐渐变细；坐标以树冠半径为单位 */
    twig(a, c, r0, r1) {
      const A = new THREE.Vector3(...a),
        B = new THREE.Vector3(...c),
        dir = B.clone().sub(A).normalize();
      const u = new THREE.Vector3(0.3, 0.1, 1).cross(dir).normalize(),
        v = dir.clone().cross(u);
      const row = [
        [A, r0],
        [B, r1],
      ].map(([p, r], e) =>
        [0, 1, 2, 3].map((k) => {
          const n = u
            .clone()
            .multiplyScalar(Math.cos(k * 2.0944))
            .addScaledVector(v, Math.sin(k * 2.0944));
          return push(p.clone().addScaledVector(n, r).toArray(), n.toArray(), [k / 3, e], [PART.twig, 0.6]);
        }),
      );
      for (let k = 0; k < 3; k++)
        index.push(row[0][k], row[0][k + 1], row[1][k + 1], row[0][k], row[1][k + 1], row[1][k]);
    },
    get count() {
      return index.length;
    },
    cone(y0, y1, r, sides, shade) {
      const tip = push([0, y1, 0], [0, 1, 0], [0.5, 0.5], [PART.core, 1]);
      const row = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * 6.28319,
          w = r * (k % 2 ? 1 : 0.86);
        row.push(
          push(
            [Math.sin(a) * w, y0, Math.cos(a) * w],
            new THREE.Vector3(Math.sin(a), 0.75, Math.cos(a)).normalize().toArray(),
            [0.5, 0.5],
            [PART.core, shade],
          ),
        );
      }
      for (let k = 0; k < sides; k++) index.push(tip, row[k], row[k + 1]);
      const under = push([0, y0 + (y1 - y0) * 0.22, 0], [0, -1, 0], [0.5, 0.5], [PART.core, 0.05]);
      for (let k = 0; k < sides; k++) index.push(under, row[k + 1], row[k]);
    },
    finish() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('part', new THREE.Float32BufferAttribute(part, 2));
      g.setIndex(index);
      return g;
    },
  };
}

/** 树冠里几团叶子的位置（树冠半径 = 1，中心在原点） */
function puffs(r) {
  const out = [[0, 0.02, 0, 0.74]];
  const n = 5,
    a0 = r() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * 6.28319 + (r() - 0.5) * 0.5,
      d = 0.56 + r() * 0.12;
    out.push([Math.cos(a) * d, -0.2 + r() * 0.36, Math.sin(a) * d, 0.44 + r() * 0.12]);
  }
  out.push([(r() - 0.5) * 0.4, 0.55, (r() - 0.5) * 0.4, 0.48]);
  return out;
}
const shadeAt = (y) => Math.max(0, Math.min(1, 0.5 + y * 0.55));

function broadleaf(seed, near) {
  const r = rand(seed),
    b = builder(),
    P = puffs(r);
  let leafEnd = 0,
    trunkEnd = 0;
  if (near) {
    for (const [i, [x, y, z, k]] of P.entries()) {
      b.blob([x, y, z], k * 0.86, i ? 0 : 1, shadeAt(y) * 0.55, 0.92);
      const n = i ? 11 : 9;
      for (let c = 0; c < n; c++) {
        // 斐波那契球面均匀撒点
        const yy = 1 - (2 * (c + 0.5)) / n,
          a = c * 2.39996 + i * 1.7,
          s = Math.sqrt(1 - yy * yy);
        const d = [Math.cos(a) * s, yy, Math.sin(a) * s];
        const q = [x + d[0] * k, y + d[1] * k * 0.92, z + d[2] * k];
        const dist = Math.hypot(...q);
        if (dist < 0.62) continue; // 被别的团盖住的不要
        const ln = new THREE.Vector3(d[0] * 0.55 + q[0], d[1] * 0.55 + q[1] + 0.12, d[2] * 0.55 + q[2])
          .normalize()
          .toArray();
        const tilt = [d[0] + (r() - 0.5) * 0.9, d[1] + (r() - 0.5) * 0.9, d[2] + (r() - 0.5) * 0.9];
        b.card(q, tilt, ln, 0.74 + r() * 0.24, r() * 6.28, shadeAt(q[1]) * (0.75 + 0.25 * r()));
      }
    }
    leafEnd = b.count;
    b.trunk(
      [
        [0, 0.34, 0, 0],
        [0.07, 0.24, 0, 0],
        [0.55, 0.17, 0.03, 0.02],
        [1.18, 0.12, 0.05, -0.03],
      ],
      7,
    );
    b.trunk(
      [
        [0.55, 0.09, 0.03, 0.02],
        [1.12, 0.05, 0.62, 0.2],
      ],
      5,
    );
    b.trunk(
      [
        [0.62, 0.08, 0.03, 0.02],
        [1.15, 0.05, -0.5, -0.36],
      ],
      5,
    );
    trunkEnd = b.count;
    for (const [i, [x, y, z]] of P.entries()) {
      const tip = i ? [x * 1.05, y + 0.18, z * 1.05] : [0.04, 0.35, -0.03];
      b.twig([0.02, -0.72 + i * 0.03, 0], tip, 0.055, 0.02);
      for (let k = 0; k < 3; k++) {
        const t = 0.45 + k * 0.2,
          from = [tip[0] * t, -0.72 + (tip[1] + 0.72) * t, tip[2] * t],
          a = r() * 6.28;
        b.twig(
          from,
          [from[0] + Math.cos(a) * 0.3 + x * 0.25, from[1] + 0.26 + r() * 0.16, from[2] + Math.sin(a) * 0.3 + z * 0.25],
          0.026,
          0.008,
        );
      }
    }
  }
  const g = b.finish();
  Object.assign(g.userData, { leafEnd, trunkEnd, end: b.count });
  return g;
}
function broadleafFar(level) {
  const b = builder(),
    P = puffs(rand(3));
  b.blob([0, 0.05, 0], 0.94, level ? 0 : 1, 0.62, 0.9, 0.1);
  if (!level) for (const [x, y, z, k] of P.slice(1, 4)) b.blob([x * 1.1, y * 1.1, z * 1.1], k * 1.06, 0, shadeAt(y));
  b.trunk(
    [
      [0, 0.26, 0, 0],
      [1.1, 0.15, 0, 0],
    ],
    level ? 3 : 4,
  );
  return b.finish();
}
/** 针叶树：几层裙摆状的圆锥，近处加一圈下垂的针叶面片 */
function conifer(near, level = 0) {
  const b = builder(),
    tiers = level ? 2 : 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers,
      r = 1.02 * (1 - t * 0.78),
      y0 = -1 + t * 2.1;
    b.cone(y0, y0 + (level ? 1.9 : 1.15) * (1 - t * 0.25), r, near ? 12 : level ? 6 : 8, 0.25 + t * 0.4);
    if (!near) continue;
    const n = Math.round(11 - i * 2);
    for (let c = 0; c < n; c++) {
      const a = (c / n) * 6.28319 + i * 0.4,
        d = [Math.cos(a), 0, Math.sin(a)];
      b.card(
        [d[0] * r * 0.82, y0 + 0.14, d[2] * r * 0.82],
        [d[0], 0.85, d[2]],
        new THREE.Vector3(d[0], 0.8, d[2]).normalize().toArray(),
        0.72 * (1 - t * 0.35),
        a * 3,
        0.35 + t * 0.5,
      );
    }
  }
  b.trunk(
    [
      [0, 0.24, 0, 0],
      [1.1, 0.14, 0, 0],
    ],
    near ? 6 : 3,
  );
  return b.finish();
}

/**
 * @param {Array<{x:number,z:number,h:number,r:number,kind:string,seed:number}>} trees
 * @param {{nearRadius?:number}} [opts]
 */
export function createTreeField(parent, shared, trees, opts = {}) {
  const group = new THREE.Group();
  group.name = 'trees';
  parent.add(group);
  const R = opts.nearRadius ?? 78;
  const mat = createFoliageMaterial(shared, R),
    farMat = createFoliageMaterial(shared, R, { far: true }),
    depthMat = createTreeDepthMaterial(shared, R);
  const near = [broadleaf(1, true), broadleaf(2, true), broadleaf(3, true), conifer(true)];
  const far = [
    [broadleafFar(0), broadleafFar(1)],
    [conifer(false, 0), conifer(false, 1)],
  ];
  const isCone = (t) => t.kind === 'evergreen';
  const fill = (mesh, list) => {
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      one = new THREE.Vector3(1, 1, 1);
    const a = mesh.geometry.attributes.tree;
    list.forEach((t, i) => {
      mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y ?? 1, t.z), q.setFromAxisAngle(up, (t.seed % 97) * 0.65), one));
      a.setXYZW(i, t.h, t.r, KIND[t.kind] ?? 0, (((t.seed * 0.61803) % 1) + 1) % 1);
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    a.needsUpdate = true;
  };
  const instanced = (geo, material, n) => {
    const g = geo.clone();
    g.setAttribute('tree', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4));
    const mesh = new THREE.InstancedMesh(g, material, Math.max(1, n));
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // 远景：每块一个网格，可以按视锥剔除
  const buckets = new Map();
  for (const t of trees) {
    const k = `${Math.floor(t.x / TILE)},${Math.floor(t.z / TILE)},${isCone(t) ? 1 : 0}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(t);
  }
  const farMeshes = [];
  for (const [k, list] of buckets) {
    const [bx, bz, cone] = k.split(',').map(Number);
    const levels = far[cone].map((geo) => {
      const m = instanced(geo, farMat, list.length);
      fill(m, list);
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3((bx + 0.5) * TILE, 6, (bz + 0.5) * TILE), TILE * 0.78);
      m.frustumCulled = true;
      return m;
    });
    farMeshes.push({ levels, x: (bx + 0.5) * TILE, z: (bz + 0.5) * TILE });
  }

  // 近景：以焦点为中心重新挑选
  const NB = 32,
    grid = new Map();
  trees.forEach((t) => {
    const k = `${Math.floor(t.x / NB)},${Math.floor(t.z / NB)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(t);
  });
  const nearMeshes = near.map((g) => {
    const m = instanced(g, mat, 900);
    m.frustumCulled = false;
    m.castShadow = true;
    m.customDepthMaterial = depthMat;
    m.count = 0;
    return m;
  });
  /** 夏天不画枝条，冬天叶子掉光后不画叶子 */
  const leafState = () => {
    const { x, y } = shared.uLeafGone.value,
      bare = Math.min(x, y) > 0.995,
      twigs = Math.max(x, y) > 0.05;
    for (const m of nearMeshes) {
      const { leafEnd, trunkEnd, end } = m.geometry.userData;
      if (!end) continue;
      const from = bare ? leafEnd : 0;
      m.geometry.setDrawRange(from, (twigs ? end : trunkEnd) - from);
    }
  };
  const last = new THREE.Vector3(1e9, 0, 1e9),
    focus = new THREE.Vector3(),
    focusU = shared.uTreeFocus.value;
  return {
    group,
    count: trees.length,
    material: mat,
    /** focus：玩家 / 鸟瞰焦点。鸟瞰时镜头离焦点远，完整的树画在镜头前面 */
    update(target, camera) {
      leafState();
      const away = Math.hypot(target.x - camera.x, target.z - camera.z),
        t = Math.min(1, (R * 0.62) / Math.max(1, away));
      focus.set(camera.x + (target.x - camera.x) * t, 0, camera.z + (target.z - camera.z) * t);
      for (const f of farMeshes) {
        const d = Math.hypot(f.x - camera.x, f.z - camera.z, Math.max(0, camera.y - 40));
        f.levels[0].visible = d < 300;
        f.levels[1].visible = !f.levels[0].visible;
      }
      if (Math.hypot(focus.x - last.x, focus.z - last.z) < 8) return;
      last.copy(focus);
      focusU.set(focus.x, focus.z);
      const lists = nearMeshes.map(() => []);
      for (let j = Math.floor((focus.z - R) / NB); j <= Math.floor((focus.z + R) / NB); j++)
        for (let i = Math.floor((focus.x - R) / NB); i <= Math.floor((focus.x + R) / NB); i++) {
          for (const t of grid.get(`${i},${j}`) ?? [])
            if (Math.hypot(t.x - focus.x, t.z - focus.z) < R) lists[isCone(t) ? 3 : t.seed % 3].push(t);
        }
      nearMeshes.forEach((m, i) => {
        if (lists[i].length > 900) lists[i].length = 900;
        fill(m, lists[i]);
        m.visible = m.count > 0;
      });
    },
    dispose() {
      for (const m of [...nearMeshes, ...farMeshes.flatMap((f) => f.levels)]) {
        m.geometry.dispose();
        m.dispose();
      }
      for (const g of [...near, ...far.flat()]) g.dispose();
      mat.dispose();
      farMat.dispose();
      depthMat.dispose();
      group.removeFromParent();
    },
  };
}
