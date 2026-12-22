// 平面多边形工具：整理轮廓、偏移、三角剖分、把折线描成带子。坐标是 [x, z]，单位和世界方块一致。
import { Earcut } from 'three/src/extras/Earcut.js';

export function signedArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

/** 去掉重复点、极短边和几乎共线的点，并统一成正方向（外法线 = (dz, -dx)） */
export function cleanRing(ring, minEdge = 0.35, minTurn = 0.035) {
  let r = ring.map((p) => [p[0], p[1]]);
  let changed = true;
  while (changed && r.length > 3) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[(i + r.length - 1) % r.length],
        b = r[i],
        c = r[(i + 1) % r.length];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]),
        l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const turn = l1 && l2 ? Math.abs(((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (l1 * l2)) : 0;
      const ahead = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0;
      if (l1 < minEdge || (turn < minTurn && ahead)) {
        r.splice(i, 1);
        i--;
        changed = true;
      }
    }
  }
  if (signedArea(r) < 0) r = r.reverse();
  return r;
}

/** 每条边（i -> i+1）的单位方向和外法线 */
export function edgesOf(r) {
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
    const dx = (b[0] - a[0]) / l,
      dz = (b[1] - a[1]) / l;
    return { a, b, l, dx, dz, nx: dz, nz: -dx };
  });
}

/** 向外偏移 d（负数向内），尖角按斜接处理并限制长度 */
export function offsetRing(r, d) {
  const e = edgesOf(r);
  return r.map((p, i) => {
    const e1 = e[(i + r.length - 1) % r.length],
      e2 = e[i];
    const k = Math.max(0.3, 1 + e1.nx * e2.nx + e1.nz * e2.nz);
    return [p[0] + ((e1.nx + e2.nx) / k) * d, p[1] + ((e1.nz + e2.nz) / k) * d];
  });
}

export function inRing(r, x, z) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0])
      c = !c;
  }
  return c;
}

/** 点到轮廓的最近距离 */
export function ringDistance(r, x, z) {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0],
      az = r[j][1],
      dx = r[i][0] - ax,
      dz = r[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** 三角剖分（可带洞）。返回朝上的三角形顶点列表 [[x,z],[x,z],[x,z]] */
export function triangulate(outer, holes = []) {
  const flat = [],
    idx = [],
    pts = [];
  const push = (r) => {
    for (const p of r) {
      flat.push(p[0], p[1]);
      pts.push(p);
    }
  };
  push(outer);
  for (const h of holes) {
    if (h.length < 3) continue;
    idx.push(pts.length);
    push(h);
  }
  const t = Earcut.triangulate(flat, idx.length ? idx : undefined, 2);
  const out = [];
  for (let i = 0; i < t.length; i += 3) {
    const a = pts[t[i]],
      b = pts[t[i + 1]],
      c = pts[t[i + 2]];
    // 从上往下看：cross 的 y 分量为正才朝上
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (Math.abs(up) < 1e-9) continue;
    out.push(up > 0 ? [a, b, c] : [a, c, b]);
  }
  return out;
}

/** 用半平面 n·p <= d 裁剪凸 / 凹多边形（Sutherland-Hodgman） */
export function clipHalf(r, nx, nz, d) {
  const out = [];
  for (let i = 0; i < r.length; i++) {
    const a = r[i],
      b = r[(i + 1) % r.length];
    const da = a[0] * nx + a[1] * nz - d,
      db = b[0] * nx + b[1] * nz - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function isConvex(r) {
  const e = edgesOf(r);
  return e.every((k, i) => {
    const n = e[(i + 1) % e.length];
    return k.dx * n.dz - k.dz * n.dx > -0.02;
  });
}
