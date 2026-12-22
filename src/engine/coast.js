// 海岸线：到海的带符号距离。coast = { line: [[x,z]...] 从北到南, sea: 'east'|'west', beach: 沙滩宽度 }

/** 正数 = 在陆地上离海岸线多少米，负数 = 在海里 */
export function seaDistance(coast, x, z) {
  const { line } = coast;
  let best = Infinity,
    crossings = 0;
  const dir = coast.sea === 'west' ? -1 : 1;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i],
      [bx, bz] = line[i + 1];
    const vx = bx - ax,
      vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
    // 朝海的方向发一条水平射线，数它和海岸线的交点：奇数 = 还没到海
    if (az > z !== bz > z) {
      const cx = ax + ((z - az) / vz) * vx;
      if ((cx - x) * dir > 0) crossings++;
    }
  }
  return crossings % 2 ? best : -best;
}
