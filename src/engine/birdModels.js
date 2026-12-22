// 鸟的模型：身体一个网格，左右翅膀各一个（好扇动）。朝 +z，体长 1，原点在脚下。两种画风用同一套比例。
import { MeshBuilder, TILE_ID, hexRgb } from '../smooth/builder.js';
import { smoothGeometry } from '../smooth/geometry.js';
import { ellipsoid, rod } from '../smooth/props.js';

// 腿长、身体（半径 xyz）、脖子（向上、向前）、头半径、嘴长、尾（长、宽、上翘）、翅（长、宽）
const SHAPES = {
  sparrow: { leg: .16, body: [.17, .17, .27], neck: [.13, .2], head: .13, beak: .1, tail: [.34, .1, .1], wing: [.5, .26] },
  crow: { leg: .16, body: [.14, .15, .24], neck: [.12, .2], head: .1, beak: .13, tail: [.52, .1, .06], wing: [.5, .24] },
  dove: { leg: .1, body: [.16, .17, .29], neck: [.15, .22], head: .09, beak: .07, tail: [.34, .14, 0], wing: [.58, .24] },
  gull: { leg: .14, body: [.13, .14, .3], neck: [.1, .27], head: .1, beak: .13, tail: [.2, .14, 0], wing: [.95, .2] },
  heron: { leg: .55, body: [.11, .13, .24], neck: [.36, .22], head: .07, beak: .24, tail: [.14, .1, -.1], wing: [.75, .3] },
  duck: { leg: 0, body: [.18, .15, .33], neck: [.2, .26], head: .11, beak: .13, tail: [.14, .14, .25], wing: [.5, .2] },
  swan: { leg: 0, body: [.19, .17, .32], neck: [.42, .3], head: .075, beak: .12, tail: [.12, .16, .3], wing: [.75, .26] },
  wader: { leg: .3, body: [.12, .12, .24], neck: [.15, .2], head: .085, beak: .28, tail: [.14, .09, 0], wing: [.55, .18] },
  raptor: { leg: .1, body: [.14, .14, .29], neck: [.08, .27], head: .1, beak: .08, tail: [.32, .18, 0], wing: [1.05, .34] },
  swift: { leg: .02, body: [.11, .1, .28], neck: [.03, .24], head: .1, beak: .04, tail: [.34, .1, 0], wing: [.95, .15] },
  woodpecker: { leg: .08, body: [.13, .14, .27], neck: [.13, .2], head: .11, beak: .17, tail: [.3, .08, -.15], wing: [.5, .24] },
  kingfisher: { leg: .06, body: [.17, .18, .24], neck: [.18, .16], head: .16, beak: .32, tail: [.12, .08, .1], wing: [.45, .22] },
  owl: { leg: .08, body: [.22, .28, .2], neck: [.32, .04], head: .2, beak: .05, tail: [.18, .14, -.4], wing: [.7, .32] }
};

const quadBoth = (b, p, rgb) => { b.quad(p[0], p[1], p[2], p[3], rgb, TILE_ID.plaster); b.quad(p[1], p[0], p[3], p[2], rgb, TILE_ID.plaster); };

/** @param {ReturnType<typeof import('../life/birdLooks.js').lookOf>} look @returns {{body:import('three').BufferGeometry, left:import('three').BufferGeometry, right:import('three').BufferGeometry, shoulder:number[], swims:boolean}} */
export function birdGeometry(look, smooth) {
  const S = SHAPES[look.shape], c = Object.fromEntries(['back', 'belly', 'head', 'wing', 'beak', 'tail'].map((k) => [k, hexRgb(look[k])]));
  const blob = (b, at, r, rgb) => (smooth ? ellipsoid(b, at, r, rgb) : b.box([at[0], at[1] - r[1], at[2]], r.map((v) => v * 1.75), rgb, TILE_ID.plaster));
  const b = new MeshBuilder(), [bx, by, bz] = S.body, y = S.leg + by;
  blob(b, [0, y, 0], [bx, by, bz], c.back);
  blob(b, [0, y - by * .22, bz * .12], [bx * .97, by * .86, bz * .93], c.belly);
  const [up, fwd] = S.neck, head = [0, y + up, fwd];
  if (up > .25) for (let k = 1; k < 4; k++) blob(b, [0, y + up * k / 4 + by * .3 * (1 - k / 4), fwd * (k / 4) ** .6], [S.head * .62, up * .2, S.head * .7], look.shape === 'heron' && k < 3 ? c.belly : c.head);
  blob(b, head, [S.head * .95, S.head, S.head * 1.1], c.head);
  // 嘴：四棱锥
  const tip = [0, head[1] - S.head * .2, head[2] + S.head + S.beak], w = S.head * .32, z0 = head[2] + S.head * .8;
  const q = [[w, head[1] + w * .7, z0], [-w, head[1] + w * .7, z0], [-w, head[1] - w, z0], [w, head[1] - w, z0]];
  for (let k = 0; k < 4; k++) b.tri(q[(k + 1) % 4], q[k], tip, c.beak, TILE_ID.plaster);
  // 眼睛
  for (const s of [-1, 1]) b.box([s * S.head * .86, head[1] + S.head * .02, head[2] + S.head * .45], [S.head * .22, S.head * .3, S.head * .3], hexRgb('#0c0c0e'), TILE_ID.plaster);
  const [tl, tw, tu] = S.tail, t0 = [y + by * .2, -bz * .75], t1 = [t0[0] + tl * tu, t0[1] - tl];
  quadBoth(b, [[-tw * .6, t0[0], t0[1]], [tw * .6, t0[0], t0[1]], [tw, t1[0], t1[1]], [-tw, t1[0], t1[1]]], c.tail);
  if (S.leg > .05) for (const s of [-1, 1]) { rod(b, [s * bx * .4, y - by * .6, 0], [s * bx * .4, 0, .02], .012 + S.leg * .02, c.beak, 4); b.box([s * bx * .4, 0, .05], [.05, .012, .12], c.beak, TILE_ID.plaster); }

  const [wl, wc] = S.wing;
  const wing = (s) => {
    const m = new MeshBuilder(), P = [[0, .05, wc * .5], [wl * .45, .06, wc * .62], [wl, 0, -wc * .25], [wl * .5, .02, -wc * .62], [0, 0, -wc * .6]].map(([x, v, z]) => [x * s, v, z]);
    const tri = (i, j, k, rgb) => { m.tri(P[i], P[j], P[k], rgb, TILE_ID.plaster); m.tri(P[j], P[i], P[k], rgb, TILE_ID.plaster); };
    const dark = c.wing.map((v) => v * .72);
    tri(0, 1, 4, c.wing); tri(1, 3, 4, c.wing); tri(1, 2, 3, dark);
    return smoothGeometry(m.finish());
  };
  return { body: smoothGeometry(b.finish()), left: wing(1), right: wing(-1), shoulder: [bx * .75, y + by * .45, bz * .15], swims: S.leg === 0 };
}
