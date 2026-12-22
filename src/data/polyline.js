// 沿折线等距取点，给行道树、路灯、长椅和道路标线用。

/**
 * @param {Array<[number,number]>} points
 * @param {number} step 间距（米） @param {number} [start] 第一个点离起点多远
 * @returns {Generator<{x:number, z:number, nx:number, nz:number, dx:number, dz:number, at:number}>} n 是左侧单位法线，d 是前进方向，at 是沿线距离
 */
export function* alongPolyline(points, step, start = 0) {
  let next = start,
    base = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i],
      [bx, bz] = points[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len;
    for (; next <= base + len; next += step) {
      const t = next - base;
      yield { x: ax + dx * t, z: az + dz * t, nx: dz, nz: -dx, dx, dz, at: next };
    }
    base += len;
  }
}
