// 平面几何小工具（本地米制坐标，点为 [x, z]）

/** 有符号面积（鞋带公式） */
export function signedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % n];
    s += x1 * z2 - x2 * z1;
  }
  return s / 2;
}

export const polygonArea = (ring) => Math.abs(signedArea(ring));

export function centroid(ring) {
  let a = 0,
    cx = 0,
    cz = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % n];
    const f = x1 * z2 - x2 * z1;
    a += f;
    cx += (x1 + x2) * f;
    cz += (z1 + z2) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = ring.length;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function ringBounds(ring) {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

/** 点是否在多边形内（射线法） */
export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 去掉首尾重复点，保证环至少 3 个点 */
export function openRing(points) {
  const r = points.slice();
  while (r.length > 1) {
    const a = r[0],
      b = r[r.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) r.pop();
    else break;
  }
  return r;
}

/**
 * 把若干条首尾相接的折线拼成闭合环（multipolygon 的 outer/inner 成员）。
 * @param {Array<Array<[number,number]>>} lines
 */
export function stitchRings(lines) {
  const pending = lines.filter((l) => l.length >= 2).map((l) => l.slice());
  const rings = [];
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  while (pending.length) {
    let cur = pending.shift();
    let progress = true;
    while (!same(cur[0], cur[cur.length - 1]) && progress) {
      progress = false;
      for (let i = 0; i < pending.length; i++) {
        const l = pending[i];
        const end = cur[cur.length - 1];
        if (same(end, l[0])) cur = cur.concat(l.slice(1));
        else if (same(end, l[l.length - 1])) cur = cur.concat(l.slice(0, -1).reverse());
        else continue;
        pending.splice(i, 1);
        progress = true;
        break;
      }
    }
    if (same(cur[0], cur[cur.length - 1]) && cur.length >= 4) rings.push(openRing(cur));
  }
  return rings;
}

/** 凸包（Andrew 单调链） */
export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [],
    upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * 最小面积外接矩形。angle：矩形一条边相对正北顺时针的角度，归一到 [0, 90)。
 * width 沿 angle 方向，depth 垂直于它（米）。
 */
export function minAreaRect(points) {
  const hull = convexHull(points);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const [x1, z1] = hull[i],
      [x2, z2] = hull[(i + 1) % hull.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 1e-9) continue;
    const ux = (x2 - x1) / len,
      uz = (z2 - z1) / len;
    let a0 = Infinity,
      a1 = -Infinity,
      b0 = Infinity,
      b1 = -Infinity;
    for (const [x, z] of hull) {
      const a = x * ux + z * uz,
        b = -x * uz + z * ux;
      if (a < a0) a0 = a;
      if (a > a1) a1 = a;
      if (b < b0) b0 = b;
      if (b > b1) b1 = b;
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) {
      const ca = (a0 + a1) / 2,
        cb = (b0 + b1) / 2;
      best = { area, ux, uz, w: a1 - a0, d: b1 - b0, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux };
    }
  }
  if (!best) return null;
  // 方向 (ux, uz) 的方位角：北 = (0,-1)，东 = (1,0)
  let angle = (Math.atan2(best.ux, -best.uz) * 180) / Math.PI;
  angle = ((angle % 90) + 90) % 90;
  // 让 width 对应东西向（heading=0 时的 X 轴）
  let width = best.w,
    depth = best.d;
  const deg = (Math.atan2(best.ux, -best.uz) * 180) / Math.PI;
  if (Math.round((((deg - angle) % 180) + 180) % 180) === 0) [width, depth] = [depth, width];
  return { center: [best.cx, best.cz], angle, width, depth };
}
