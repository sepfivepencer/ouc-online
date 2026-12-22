// 行人走的路网：把校园道路连成图，沿路往前走，到路口可能拐弯，走到头就折返。纯逻辑，单位是方块。

const WALK = new Set(['path', 'service', 'minor', 'major']);
const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;

/** @param {Array<{kind:string, width:number, points:number[][]}>} roads 单位米 @param {number} s 方块边长 @param {(x:number,z:number)=>boolean} inside 哪些点算校园里 */
export function createWalkways(roads, s, inside) {
  const lines = [],
    joints = new Map();
  for (const r of roads) {
    if (!WALK.has(r.kind)) continue;
    const pts = r.points.map(([x, z]) => [x / s, z / s]);
    if (pts.length < 2 || !pts.some(([x, z]) => inside(x, z))) continue;
    const at = [0];
    for (let i = 1; i < pts.length; i++)
      at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    if (at[at.length - 1] < 6) continue;
    const n = lines.push({ kind: r.kind, half: r.width / s / 2, pts, at, length: at[at.length - 1] }) - 1;
    r.points.forEach((p, i) => {
      const k = key(p);
      if (!joints.has(k)) joints.set(k, []);
      joints.get(k).push([n, i]);
    });
  }
  const jointAt = lines.map(() => ({}));
  for (const list of joints.values()) if (list.length > 1) for (const [n, i] of list) jointAt[n][i] = list;
  // 每隔 8 格取一个点，找附近的路用
  const samples = [];
  lines.forEach((l, n) => {
    for (let d = 3; d < l.length - 2; d += 8) {
      const [x, z] = place(l, d);
      if (inside(x, z)) samples.push({ n, d, x, z });
    }
  });

  function place(l, d) {
    let i = 1;
    while (i < l.at.length - 1 && l.at[i] < d) i++;
    const t = (d - l.at[i - 1]) / Math.max(1e-6, l.at[i] - l.at[i - 1]),
      [ax, az] = l.pts[i - 1],
      [bx, bz] = l.pts[i],
      len = l.at[i] - l.at[i - 1] || 1;
    return [ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / len, (bz - az) / len];
  }
  return {
    lines,
    samples,
    /** 路上离路口 d 远的点和路的方向 @returns {[number, number, number, number]} */
    place: (n, d) => place(lines[n], d),
    /**
     * 往前走 step；w 是 {line, d, dir}，原地修改
     * @param {()=>number} rng
     */
    advance(w, step, rng) {
      const l = lines[w.line],
        from = w.d;
      w.d += step * w.dir;
      for (let i = w.dir > 0 ? 0 : l.at.length - 1; i >= 0 && i < l.at.length; i += w.dir) {
        const passed = w.dir > 0 ? l.at[i] > from && l.at[i] <= w.d : l.at[i] < from && l.at[i] >= w.d;
        if (!passed) continue;
        const end = i === 0 || i === l.at.length - 1,
          turns = jointAt[w.line][i]?.filter(([n]) => n !== w.line);
        if (turns?.length && (end || rng() < 0.35)) {
          const [n, k] = turns[Math.floor(rng() * turns.length)],
            m = lines[n];
          w.line = n;
          w.d = m.at[k];
          w.dir = k === 0 ? 1 : k === m.at.length - 1 ? -1 : rng() < 0.5 ? 1 : -1;
          return true;
        }
        if (end) {
          w.d = l.at[i];
          w.dir *= -1;
          return true;
        }
      }
      return false;
    },
  };
}
