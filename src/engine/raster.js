// 栅格化：多边形填充（偶奇规则，取格子中心）和粗线段。坐标单位为米，输出方块坐标。

/**
 * @param {Array<Array<[number,number]>>} rings 外环 + 洞
 * @param {number} s 方块边长（米）
 * @param {(x:number, z:number) => void} cb
 */
export function fillPolygon(rings, s, cb) {
  let minZ = Infinity,
    maxZ = -Infinity;
  for (const r of rings)
    for (const p of r) {
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
  const z0 = Math.ceil(minZ / s - 0.5),
    z1 = Math.floor(maxZ / s - 0.5);
  const xs = [];
  for (let z = z0; z <= z1; z++) {
    const zc = (z + 0.5) * s;
    xs.length = 0;
    for (const r of rings) {
      for (let i = 0, n = r.length, j = n - 1; i < n; j = i++) {
        const [xi, zi] = r[i],
          [xj, zj] = r[j];
        if (zi > zc !== zj > zc) xs.push(xi + ((zc - zi) * (xj - xi)) / (zj - zi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.ceil(xs[k] / s - 0.5),
        xb = Math.floor(xs[k + 1] / s - 0.5);
      for (let x = xa; x <= xb; x++) cb(x, z);
    }
  }
}

/** 按宽度栅格化折线（格子中心到线段距离 ≤ width/2） */
export function strokePolyline(points, width, s, cb) {
  const r = Math.max(width / 2, s * 0.5);
  const seen = new Set();
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i],
      [bx, bz] = points[i + 1];
    const x0 = Math.floor((Math.min(ax, bx) - r) / s),
      x1 = Math.ceil((Math.max(ax, bx) + r) / s);
    const z0 = Math.floor((Math.min(az, bz) - r) / s),
      z1 = Math.ceil((Math.max(az, bz) + r) / s);
    const dx = bx - ax,
      dz = bz - az,
      len2 = dx * dx + dz * dz || 1e-9;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * s,
          pz = (z + 0.5) * s;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
        const ex = ax + t * dx - px,
          ez = az + t * dz - pz;
        if (ex * ex + ez * ez <= r * r) {
          const k = (x + 1e6) * 4194304 + z + 1e6; // 每格一个编号，不能用会撞的哈希，否则路面上会漏出草地
          if (seen.has(k) && seen.size < 1e6) continue;
          seen.add(k);
          cb(x, z);
        }
      }
    }
  }
}

/** 多边形在方块网格上的格子集合（用 "x,z" 字符串不划算，返回包围盒 + 位图） */
export function rasterMask(rings, s) {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const r of rings)
    for (const [x, z] of r) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  const bx0 = Math.floor(minX / s) - 1,
    bz0 = Math.floor(minZ / s) - 1;
  const w = Math.floor(maxX / s) + 2 - bx0,
    h = Math.floor(maxZ / s) + 2 - bz0;
  const mask = new Uint8Array(Math.max(0, w * h));
  let count = 0;
  fillPolygon(rings, s, (x, z) => {
    const i = (z - bz0) * w + (x - bx0);
    if (i >= 0 && i < mask.length && !mask[i]) {
      mask[i] = 1;
      count++;
    }
  });
  return { x0: bx0, z0: bz0, w, h, mask, count };
}
