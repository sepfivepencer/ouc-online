// 鸟的模型：身体一个网格，左右翅膀各一个（好扇动）。朝 +z，体长 1，原点在脚下。两种画风用同一套比例。
import { MeshBuilder, TILE_ID, hexRgb } from '../smooth/builder.js';
import { smoothGeometry } from '../smooth/geometry.js';
import { ellipsoid, rod } from '../smooth/props.js';

// 腿长、身体（半径 xyz）、脖子（向上、向前）、头半径、嘴长、尾（长、宽、上翘）、翅（长、宽）
const SHAPES = {
  sparrow: {
    leg: 0.16,
    body: [0.17, 0.17, 0.27],
    neck: [0.13, 0.2],
    head: 0.13,
    beak: 0.1,
    tail: [0.34, 0.1, 0.1],
    wing: [0.5, 0.26],
  },
  crow: {
    leg: 0.16,
    body: [0.14, 0.15, 0.24],
    neck: [0.12, 0.2],
    head: 0.1,
    beak: 0.13,
    tail: [0.52, 0.1, 0.06],
    wing: [0.5, 0.24],
  },
  dove: {
    leg: 0.1,
    body: [0.16, 0.17, 0.29],
    neck: [0.15, 0.22],
    head: 0.09,
    beak: 0.07,
    tail: [0.34, 0.14, 0],
    wing: [0.58, 0.24],
  },
  gull: {
    leg: 0.14,
    body: [0.13, 0.14, 0.3],
    neck: [0.1, 0.27],
    head: 0.1,
    beak: 0.13,
    tail: [0.2, 0.14, 0],
    wing: [0.95, 0.2],
  },
  heron: {
    leg: 0.55,
    body: [0.11, 0.13, 0.24],
    neck: [0.36, 0.22],
    head: 0.07,
    beak: 0.24,
    tail: [0.14, 0.1, -0.1],
    wing: [0.75, 0.3],
  },
  duck: {
    leg: 0,
    body: [0.18, 0.15, 0.33],
    neck: [0.2, 0.26],
    head: 0.11,
    beak: 0.13,
    tail: [0.14, 0.14, 0.25],
    wing: [0.5, 0.2],
  },
  swan: {
    leg: 0,
    body: [0.19, 0.17, 0.32],
    neck: [0.42, 0.3],
    head: 0.075,
    beak: 0.12,
    tail: [0.12, 0.16, 0.3],
    wing: [0.75, 0.26],
  },
  wader: {
    leg: 0.3,
    body: [0.12, 0.12, 0.24],
    neck: [0.15, 0.2],
    head: 0.085,
    beak: 0.28,
    tail: [0.14, 0.09, 0],
    wing: [0.55, 0.18],
  },
  raptor: {
    leg: 0.1,
    body: [0.14, 0.14, 0.29],
    neck: [0.08, 0.27],
    head: 0.1,
    beak: 0.08,
    tail: [0.32, 0.18, 0],
    wing: [1.05, 0.34],
  },
  swift: {
    leg: 0.02,
    body: [0.11, 0.1, 0.28],
    neck: [0.03, 0.24],
    head: 0.1,
    beak: 0.04,
    tail: [0.34, 0.1, 0],
    wing: [0.95, 0.15],
  },
  woodpecker: {
    leg: 0.08,
    body: [0.13, 0.14, 0.27],
    neck: [0.13, 0.2],
    head: 0.11,
    beak: 0.17,
    tail: [0.3, 0.08, -0.15],
    wing: [0.5, 0.24],
  },
  kingfisher: {
    leg: 0.06,
    body: [0.17, 0.18, 0.24],
    neck: [0.18, 0.16],
    head: 0.16,
    beak: 0.32,
    tail: [0.12, 0.08, 0.1],
    wing: [0.45, 0.22],
  },
  owl: {
    leg: 0.08,
    body: [0.22, 0.28, 0.2],
    neck: [0.32, 0.04],
    head: 0.2,
    beak: 0.05,
    tail: [0.18, 0.14, -0.4],
    wing: [0.7, 0.32],
  },
};

const quadBoth = (b, p, rgb) => {
  b.quad(p[0], p[1], p[2], p[3], rgb, TILE_ID.plaster);
  b.quad(p[1], p[0], p[3], p[2], rgb, TILE_ID.plaster);
};

/** @param {ReturnType<typeof import('../life/birdLooks.js').lookOf>} look @returns {{body:import('three').BufferGeometry, left:import('three').BufferGeometry, right:import('three').BufferGeometry, shoulder:number[], swims:boolean}} */
export function birdGeometry(look, smooth) {
  const S = SHAPES[look.shape],
    c = Object.fromEntries(['back', 'belly', 'head', 'wing', 'beak', 'tail'].map((k) => [k, hexRgb(look[k])]));
  const blob = (b, at, r, rgb) =>
    smooth
      ? ellipsoid(b, at, r, rgb)
      : b.box(
          [at[0], at[1] - r[1], at[2]],
          r.map((v) => v * 1.75),
          rgb,
          TILE_ID.plaster,
        );
  const b = new MeshBuilder(),
    [bx, by, bz] = S.body,
    y = S.leg + by;
  blob(b, [0, y, 0], [bx, by, bz], c.back);
  blob(b, [0, y - by * 0.22, bz * 0.12], [bx * 0.97, by * 0.86, bz * 0.93], c.belly);
  const [up, fwd] = S.neck,
    head = [0, y + up, fwd];
  if (up > 0.25)
    for (let k = 1; k < 4; k++)
      blob(
        b,
        [0, y + (up * k) / 4 + by * 0.3 * (1 - k / 4), fwd * (k / 4) ** 0.6],
        [S.head * 0.62, up * 0.2, S.head * 0.7],
        look.shape === 'heron' && k < 3 ? c.belly : c.head,
      );
  blob(b, head, [S.head * 0.95, S.head, S.head * 1.1], c.head);
  // 嘴：四棱锥
  const tip = [0, head[1] - S.head * 0.2, head[2] + S.head + S.beak],
    w = S.head * 0.32,
    z0 = head[2] + S.head * 0.8;
  const q = [
    [w, head[1] + w * 0.7, z0],
    [-w, head[1] + w * 0.7, z0],
    [-w, head[1] - w, z0],
    [w, head[1] - w, z0],
  ];
  for (let k = 0; k < 4; k++) b.tri(q[(k + 1) % 4], q[k], tip, c.beak, TILE_ID.plaster);
  // 眼睛
  for (const s of [-1, 1])
    b.box(
      [s * S.head * 0.86, head[1] + S.head * 0.02, head[2] + S.head * 0.45],
      [S.head * 0.22, S.head * 0.3, S.head * 0.3],
      hexRgb('#0c0c0e'),
      TILE_ID.plaster,
    );
  const [tl, tw, tu] = S.tail,
    t0 = [y + by * 0.2, -bz * 0.75],
    t1 = [t0[0] + tl * tu, t0[1] - tl];
  quadBoth(
    b,
    [
      [-tw * 0.6, t0[0], t0[1]],
      [tw * 0.6, t0[0], t0[1]],
      [tw, t1[0], t1[1]],
      [-tw, t1[0], t1[1]],
    ],
    c.tail,
  );
  if (S.leg > 0.05)
    for (const s of [-1, 1]) {
      rod(b, [s * bx * 0.4, y - by * 0.6, 0], [s * bx * 0.4, 0, 0.02], 0.012 + S.leg * 0.02, c.beak, 4);
      b.box([s * bx * 0.4, 0, 0.05], [0.05, 0.012, 0.12], c.beak, TILE_ID.plaster);
    }

  const [wl, wc] = S.wing;
  const wing = (s) => {
    const m = new MeshBuilder(),
      P = [
        [0, 0.05, wc * 0.5],
        [wl * 0.45, 0.06, wc * 0.62],
        [wl, 0, -wc * 0.25],
        [wl * 0.5, 0.02, -wc * 0.62],
        [0, 0, -wc * 0.6],
      ].map(([x, v, z]) => [x * s, v, z]);
    const tri = (i, j, k, rgb) => {
      m.tri(P[i], P[j], P[k], rgb, TILE_ID.plaster);
      m.tri(P[j], P[i], P[k], rgb, TILE_ID.plaster);
    };
    const dark = c.wing.map((v) => v * 0.72);
    tri(0, 1, 4, c.wing);
    tri(1, 3, 4, c.wing);
    tri(1, 2, 3, dark);
    return smoothGeometry(m.finish());
  };
  return {
    body: smoothGeometry(b.finish()),
    left: wing(1),
    right: wing(-1),
    shoulder: [bx * 0.75, y + by * 0.45, bz * 0.15],
    swims: S.leg === 0,
  };
}
