// 圆润人物的几何工具：参数曲面、放样、渐变粗细的管子。所有形状用顶点颜色，按材质合并成少量网格。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => a + (b - a) * t;

/** 让三角形朝外：相对参考点的有向体积为负就整体翻面 */
function orient(g, ref = [0, 0, 0]) {
  const p = g.attributes.position,
    idx = g.index.array;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    o = V(ref);
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]).sub(o);
    b.fromBufferAttribute(p, idx[i + 1]).sub(o);
    c.fromBufferAttribute(p, idx[i + 2]).sub(o);
    vol += a.dot(b.cross(c));
  }
  if (vol < 0)
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i];
      idx[i] = idx[i + 2];
      idx[i + 2] = t;
    }
  g.computeVertexNormals();
  return g;
}

/**
 * 参数曲面：fn(u, v) -> [x, y, z]，u、v 都是 0~1。
 * wrapU：u 方向首尾相接（共用顶点，法线连续，没有接缝）。
 */
export function surface(nu, nv, fn, { wrapU = false, ref } = {}) {
  const pos = [],
    idx = [];
  const cols = wrapU ? nu : nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) pos.push(...fn(i / nu, j / nv));
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * cols + i,
        b = j * cols + ((i + 1) % cols),
        c = a + cols,
        d = b + cols;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return orient(g, ref);
}

/** 椭球；fn 可以再改顶点 */
export function ball([x, y, z], [rx, ry, rz], { seg = 24, rot } = {}) {
  const g = new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7)));
  g.scale(rx, ry, rz);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  g.translate(x, y, z);
  return g;
}

/**
 * 沿曲线的渐变管子，两端圆头。
 * radius(t) 返回半径，或 [宽, 厚]；给了 out(p)（朝外方向）时，厚度方向贴着它，用来做头发和贴身的带子。
 */
export function tube(points, radius, { segs = 18, sides = 12, out, cap = 0.5, even = 0 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(V), false, 'centripetal');
  const len = curve.getLength();
  const n = new THREE.Vector3(),
    b = new THREE.Vector3();
  return surface(
    sides,
    segs,
    (() => {
      const cache = new Map();
      const at = (v) => {
        if (cache.has(v)) return cache.get(v);
        const t = mix((1 - Math.cos(Math.PI * v)) / 2, v, even); // 两端更密，圆头才圆；even 越大中间越密（要弯曲的关节处）
        const p = curve.getPointAt(t),
          tan = curve.getTangentAt(t);
        n.copy(out ? V(out(p)) : Math.abs(tan.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
        n.addScaledVector(tan, -n.dot(tan)).normalize();
        b.crossVectors(tan, n);
        const r = radius(t),
          [rw, rh] = Array.isArray(r) ? r : [r, r];
        const capLen = Math.max(1e-4, (cap * 2 * Math.max(rw, rh)) / len);
        const e = Math.min(1, Math.min(t, 1 - t) / capLen);
        const round = Math.sqrt(Math.max(0, 1 - (1 - e) ** 2));
        const f = { p, n: n.clone(), b: b.clone(), w: rw * round, h: rh * round };
        cache.set(v, f);
        return f;
      };
      return (u, v) => {
        const f = at(v),
          a = u * Math.PI * 2,
          c = Math.cos(a) * f.w,
          s = Math.sin(a) * f.h;
        return [f.p.x + f.b.x * c + f.n.x * s, f.p.y + f.b.y * c + f.n.y * s, f.p.z + f.b.z * c + f.n.z * s];
      };
    })(),
    { wrapU: true, ref: curve.getPointAt(0.5) },
  );
}

/**
 * 竖直放样：rings = [y, 半宽, 半深, z 偏移?][]，从下到上，截面是超椭圆。
 * 返回 { geo(inflate), front(x, y), point(angle, y) }，front 给出表面 z，方便贴口袋、拉链。
 */
export function loft(rings, { n = 2.5, sides = 36, segs = 28 } = {}) {
  const ys = rings.map((r) => r[0]);
  const curve = (k) => (y) => {
    let i = 0;
    while (i < ys.length - 2 && y > ys[i + 1]) i++;
    const t = Math.min(1, Math.max(0, (y - ys[i]) / (ys[i + 1] - ys[i])));
    const at = (j) => rings[Math.min(ys.length - 1, Math.max(0, j))][k] ?? 0;
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const m1 = (p2 - p0) / 2,
      m2 = (p3 - p1) / 2;
    const mono = (m) => ((p2 - p1) * m <= 0 ? 0 : Math.abs(m) > 3 * Math.abs(p2 - p1) ? 3 * (p2 - p1) : m);
    const a = mono(m1),
      c = mono(m2);
    return (
      p1 * (2 * t ** 3 - 3 * t ** 2 + 1) +
      a * (t ** 3 - 2 * t ** 2 + t) +
      p2 * (-2 * t ** 3 + 3 * t ** 2) +
      c * (t ** 3 - t ** 2)
    );
  };
  const rx = curve(1),
    rz = curve(2),
    cz = curve(3);
  const pw = (v) => Math.sign(v) * Math.abs(v) ** (2 / n);
  /** angle：0 = 正前方（+z），逆时针到 +x */
  const point = (angle, y, inflate = 0) => [
    pw(Math.sin(angle)) * (rx(y) + inflate),
    y,
    pw(Math.cos(angle)) * (rz(y) + inflate) + cz(y),
  ];
  const y0 = ys[0],
    y1 = ys[ys.length - 1];
  return {
    point,
    rx,
    rz,
    front: (x, y) => rz(y) * (1 - Math.min(1, Math.abs(x) / rx(y)) ** n) ** (1 / n) + cz(y),
    geo: (inflate = 0, from = y0, to = y1) =>
      surface(
        sides,
        segs,
        (u, v) => {
          const y = mix(from, to, v);
          const e = Math.min(v, 1 - v) * segs; // 两端收口
          const p = point(u * Math.PI * 2, y, inflate);
          if (e < 1e-6) return [0, y, cz(y)];
          if (e < 1.01) {
            p[1] = v < 0.5 ? from + 0.002 : to - 0.002;
            return [p[0] * 0.93, p[1], (p[2] - cz(y)) * 0.93 + cz(y)];
          }
          return p;
        },
        { wrapU: true, ref: [0, (from + to) / 2, 0] },
      ),
  };
}

/**
 * 收集带颜色的形状，最后按材质合并：matte（皮肤、头发、布料）和 gloss（眼睛、镜片）。
 * weights：蒙皮权重，骨骼编号（整块跟着一根骨头），或 (x, y, z) => 各骨头的权重。
 */
export class Builder {
  constructor(weights = 0) {
    this.sets = { matte: [], gloss: [] };
    this.weights = weights;
  }
  /** color：十六进制颜色，或 (x, y, z) => THREE.Color */
  add(g, color, { gloss = false, weights = this.weights } = {}) {
    const fn = typeof color === 'function' ? color : null;
    const base = fn ? null : new THREE.Color(color);
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3),
      w = new Float32Array(p.count * 4),
      id = new Uint16Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      (fn ? fn(x, y, z) : base).toArray(c, i * 3);
      const ws = typeof weights === 'function' ? weights(x, y, z) : null;
      for (let k = 0; k < 4; k++) {
        id[i * 4 + k] = ws ? k : k ? 0 : weights;
        w[i * 4 + k] = ws ? (ws[k] ?? 0) : k ? 0 : 1;
      }
      if (ws) for (let k = ws.length; k < 4; k++) id[i * 4 + k] = 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(id, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    for (const k of Object.keys(g.attributes))
      if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
    this.sets[gloss ? 'gloss' : 'matte'].push(g);
    return this;
  }
  /**
   * 合并后挂到 parent。给了 bones 就做成蒙皮网格（此时骨架必须是初始姿势，形状写在 parent 的坐标里），否则是普通网格。
   */
  build(parent, materials, bones) {
    let skeleton = null;
    for (const [k, list] of Object.entries(this.sets)) {
      if (!list.length) continue;
      const g = mergeGeometries(list);
      for (const s of list) s.dispose();
      let m;
      if (bones) {
        m = new THREE.SkinnedMesh(g, materials[k]);
        m.frustumCulled = false; // 动作会超出初始包围盒
        parent.add(m);
        m.updateWorldMatrix(true, false);
        m.bind((skeleton ??= new THREE.Skeleton(bones)), m.matrixWorld);
      } else {
        g.deleteAttribute('skinIndex');
        g.deleteAttribute('skinWeight');
        m = new THREE.Mesh(g, materials[k]);
        parent.add(m);
      }
      m.castShadow = k === 'matte';
    }
    return parent;
  }
}
