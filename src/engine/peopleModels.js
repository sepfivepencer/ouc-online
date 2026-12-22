// 路上行人的模型：身子（带头、头发、书包）、胳膊、腿、雨伞各一个网格，胳膊和腿的原点在关节上，好摆动。面朝 +z，身高 1.7 米。
import { MeshBuilder, TILE_ID, hexRgb } from '../smooth/builder.js';
import { smoothGeometry } from '../smooth/geometry.js';
import { ellipsoid, rod } from '../smooth/props.js';

const SKIN = ['#f0c9a6', '#e6b890', '#d9a77c'];
const HAIR = ['#17120f', '#2a1c14', '#1b1b20', '#4a3020'];
// 上衣、裤子、书包、是否长发
const WARM = [
  ['#2f3b52', '#2a2d35', '#c04a3a', 0],
  ['#d8d2c4', '#3a4254', '#4a5a48', 1],
  ['#1f2126', '#4c5666', null, 0],
  ['#8c4a45', '#24262c', '#39414f', 1],
  ['#5b6f58', '#33363d', '#26282e', 0],
  ['#e4b7bd', '#58606e', null, 1],
  ['#7b8794', '#2c3038', '#30343c', 0],
  ['#b98a4e', '#2f3440', null, 1],
];
const COOL = [
  ['#f2f2ee', '#3a4a66', '#33507a', 0],
  ['#f3d36b', '#e9e4d8', null, 1],
  ['#3f6fa8', '#8c8574', '#2a2d35', 0],
  ['#f0a8b0', '#4c5870', '#e8e2d4', 1],
  ['#2e3238', '#6b7380', '#3f5a46', 0],
  ['#a9cfe0', '#f0eee8', null, 1],
  ['#d25b4a', '#2f3542', '#2a2d35', 0],
  ['#cfe0c0', '#3e4656', '#7a4a3a', 1],
];
const UMBRELLA = ['#2f4a78', '#1f2226', '#a83c3c', '#4d7a62', '#d9c98a', '#6a4a80', '#3b3f46', '#c77a9a'];
export const LOOKS = WARM.length;

export const HIP = [0.088, 0.82, 0],
  SHOULDER = [0.225, 1.36, 0];

/** @param {number} i 第几种打扮 @param {boolean} cold 冬装（长外套）还是夏装（短袖） */
export function personGeometry(i, cold, smooth) {
  const [top, pants, bag, long] = (cold ? WARM : COOL)[i].map((c) => (typeof c === 'string' ? hexRgb(c) : c));
  const skin = hexRgb(SKIN[i % SKIN.length]),
    hair = hexRgb(HAIR[i % HAIR.length]),
    shoe = hexRgb(i % 2 ? '#f0f0ee' : '#2b2c30');
  const blob = (b, at, r, rgb, detail = 1) =>
    smooth
      ? ellipsoid(b, at, r, rgb, detail)
      : b.box([at[0], at[1] - r[1], at[2]], [r[0] * 1.8, r[1] * 1.9, r[2] * 1.8], rgb, TILE_ID.plaster);
  const limb = (b, y0, y1, r, rgb) =>
    smooth
      ? rod(b, [0, y0, 0], [0, y1, 0], r, rgb, 7)
      : b.box([0, Math.min(y0, y1), 0], [r * 1.8, Math.abs(y1 - y0), r * 1.8], rgb, TILE_ID.plaster);

  const body = new MeshBuilder();
  blob(body, [0, 1.14, 0], [cold ? 0.225 : 0.2, 0.32, cold ? 0.155 : 0.13], top);
  if (cold) blob(body, [0, 0.88, 0], [0.2, 0.2, 0.15], top);
  else blob(body, [0, 0.87, 0], [0.165, 0.14, 0.125], pants);
  if (cold) blob(body, [0, 1.42, 0.01], [0.11, 0.06, 0.11], top);
  else blob(body, [0, 1.44, 0], [0.055, 0.07, 0.055], skin);
  blob(body, [0, 1.58, 0.01], [0.095, 0.122, 0.108], skin);
  blob(body, [0, 1.625, -0.018], [0.108, 0.1, 0.118], hair);
  if (long) blob(body, [0, 1.5, -0.075], [0.1, 0.17, 0.05], hair);
  for (const s of [-1, 1])
    body.box([s * 0.04, 1.575, 0.112], [0.018, 0.024, 0.012], hexRgb('#1a1512'), TILE_ID.plaster);
  if (bag) blob(body, [0, 1.16, -0.2], [0.15, 0.21, 0.09], bag);

  const arm = new MeshBuilder();
  limb(arm, 0.02, cold ? -0.5 : -0.24, cold ? 0.06 : 0.055, top);
  if (!cold) limb(arm, -0.22, -0.5, 0.036, skin);
  blob(arm, [0, -0.55, 0], [0.04, 0.06, 0.045], skin, 0);

  const leg = new MeshBuilder();
  limb(leg, 0.02, -0.76, 0.072, pants);
  leg.box([0, -0.82, 0.03], [0.095, 0.075, 0.25], shoe, TILE_ID.plaster);

  const umbrella = new MeshBuilder(),
    cloth = hexRgb(UMBRELLA[i]),
    dark = cloth.map((v) => v * 0.55),
    n = smooth ? 12 : 4,
    R = 0.58;
  rod(umbrella, [0, 1.15, 0], [0, 2.02, 0], 0.012, hexRgb('#8a8f96'), 4);
  for (let k = 0; k < n; k++) {
    const at = (j, r, y) => {
      const a = ((j + 0.5) / n) * 6.28319;
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    };
    umbrella.quad(
      at(k, R, 1.86),
      at(k + 1, R, 1.86),
      at(k + 1, R * 0.5, 1.98),
      at(k, R * 0.5, 1.98),
      cloth,
      TILE_ID.plaster,
    );
    umbrella.tri(at(k, R * 0.5, 1.98), at(k + 1, R * 0.5, 1.98), [0, 2.03, 0], cloth, TILE_ID.plaster);
    umbrella.tri(at(k + 1, R, 1.86), at(k, R, 1.86), [0, 2.0, 0], dark, TILE_ID.plaster);
  }
  return {
    body: smoothGeometry(body.finish()),
    arm: smoothGeometry(arm.finish()),
    leg: smoothGeometry(leg.finish()),
    umbrella: smoothGeometry(umbrella.finish()),
  };
}
