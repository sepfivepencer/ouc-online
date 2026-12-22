// 室内家具模型（小方盒拼成，单位米，原点在底面中心）。正面朝 +z。
import { boxGeometry, modelBoxes } from '../engine/boxModel.js';
import models from '../../data/assets/models.json';
import { idx } from '../engine/palette.js';

const WOOD = idx('wood', 4),
  WOOD_D = idx('wood', 3),
  METAL = idx('metal', 3),
  WHITE = idx('stone', 3),
  DARK = idx('metal', 2),
  LAMP = idx('lamp', 1);
const CLOTH = [
  [0.06, 0.16, 0.36],
  [0.42, 0.07, 0.06],
  [0.08, 0.28, 0.14],
  [0.55, 0.38, 0.1],
  [0.24, 0.1, 0.3],
];
const legs = (w, d, h, c = METAL, t = 0.05) =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => ({ at: [a * (w / 2 - t), 0, b * (d / 2 - t)], size: [t, h, t], c }));
const move = (list, x, z, y = 0) => list.map((b) => ({ ...b, at: [b.at[0] + x, b.at[1] + y, b.at[2] + z] }));
/** 椅子，靠背在 -z 一侧（人朝 +z 坐）；flip 时相反 */
const chair = (x, z, flip = false, c = CLOTH[0]) =>
  move(
    [
      ...legs(0.42, 0.42, 0.44),
      { at: [0, 0.44, 0], size: [0.44, 0.05, 0.44], c },
      { at: [0, 0.55, flip ? 0.2 : -0.2], size: [0.42, 0.4, 0.05], c },
    ],
    x,
    z,
  );
const books = (y) =>
  Array.from({ length: 13 }, (_, i) => ({
    at: [-1.32 + i * 0.22, y, 0],
    size: [0.17, 0.26 + ((i * 7) % 5) * 0.025, 0.52],
    c: CLOTH[(i * 3 + Math.round(y * 5)) % 5],
  }));

export function furnitureModels() {
  const M = (boxes, radius = 60) => ({ geometry: boxGeometry(boxes), radius, shadow: true });
  return {
    desk: M([
      ...move(legs(0.95, 0.45, 0.7), 0, 0.22),
      { at: [0, 0.7, 0.22], size: [1, 0.05, 0.5], c: WOOD },
      { at: [0, 0.5, 0.22], size: [0.9, 0.04, 0.4], c: METAL },
      ...chair(0, -0.3),
    ]),
    officeDesk: M([
      ...legs(1.6, 0.7, 0.7),
      { at: [0, 0.7, 0], size: [1.7, 0.05, 0.75], c: WOOD },
      { at: [0.55, 0.1, 0], size: [0.45, 0.6, 0.6], c: WHITE },
      { at: [-0.1, 0.78, -0.12], size: [0.62, 0.38, 0.04], c: DARK },
      { at: [-0.1, 0.75, -0.12], size: [0.1, 0.1, 0.1], c: DARK },
      { at: [-0.1, 0.75, 0.16], size: [0.42, 0.02, 0.15], c: METAL },
    ]),
    blackboard: M([
      { at: [0, 0, 0], size: [4.2, 1.35, 0.06], c: [0.012, 0.06, 0.035] },
      { at: [0, -0.06, 0.03], size: [4.3, 0.07, 0.14], c: WOOD_D },
      { at: [0, 1.35, 0], size: [4.3, 0.06, 0.08], c: WOOD_D },
      { at: [-0.9, 0.85, 0.035], size: [1.3, 0.04, 0.01], c: WHITE },
      { at: [-1.1, 0.65, 0.035], size: [0.9, 0.04, 0.01], c: WHITE },
      { at: [0.9, 0.7, 0.035], size: [0.9, 0.04, 0.01], c: WHITE },
    ]),
    lectern: M([
      { at: [0, 0, 0], size: [0.7, 1.05, 0.5], c: WOOD_D },
      { at: [0, 1.05, 0.03], size: [0.8, 0.06, 0.6], c: WOOD },
    ]),
    bunk: M([
      // 上床下桌，长边沿 x（2 米），正面朝 +z
      ...legs(2, 0.95, 1.62, METAL, 0.06),
      { at: [0, 1.5, 0], size: [2, 0.1, 0.95], c: METAL },
      { at: [0, 1.6, 0], size: [1.92, 0.14, 0.88], c: WHITE },
      { at: [0.25, 1.72, 0], size: [1.4, 0.1, 0.9], c: CLOTH[0] },
      { at: [-0.74, 1.72, 0], size: [0.36, 0.12, 0.6], c: WHITE },
      { at: [-0.3, 0.7, -0.12], size: [1.3, 0.05, 0.65], c: WOOD },
      { at: [0.72, 0, -0.05], size: [0.52, 1.46, 0.8], c: WOOD },
      { at: [-0.3, 1.05, -0.36], size: [1.3, 0.04, 0.2], c: WOOD },
      ...[-0.7, -0.5, -0.3].map((x, i) => ({ at: [x, 1.09, -0.36], size: [0.14, 0.24, 0.16], c: CLOTH[i + 1] })),
      ...chair(-0.3, 0.28, true),
    ]),
    wardrobe: M([
      { at: [0, 0, 0], size: [0.92, 1.95, 0.6], c: WOOD },
      { at: [0, 0.1, 0.305], size: [0.02, 1.7, 0.01], c: DARK },
      { at: [0.1, 1, 0.32], size: [0.03, 0.2, 0.03], c: METAL },
    ]),
    bookshelf: M([
      { at: [0, 0, 0], size: [3, 0.1, 0.6], c: WOOD_D },
      ...[0.1, 0.53, 0.96, 1.39, 1.82].map((y) => ({ at: [0, y, 0], size: [3, 0.04, 0.6], c: WOOD_D })),
      ...[-1.48, 0, 1.48].map((x) => ({ at: [x, 0, 0], size: [0.05, 1.9, 0.62], c: WOOD_D })),
      { at: [0, 0.1, 0], size: [2.95, 1.75, 0.03], c: WOOD_D },
      ...[0.14, 0.57, 1.0, 1.43].flatMap(books),
    ]),
    readTable: M([
      ...legs(2.6, 0.95, 0.72, WOOD_D, 0.08),
      { at: [0, 0.72, 0], size: [2.8, 0.06, 1], c: WOOD },
      { at: [0, 0.78, 0], size: [2.4, 0.3, 0.03], c: WHITE },
      { at: [0, 1.1, 0], size: [2.2, 0.06, 0.16], c: LAMP, tile: 'lamp', glow: 0.7 },
      { at: [-0.7, 0.78, 0.28], size: [0.3, 0.04, 0.22], c: CLOTH[1] },
      { at: [0.6, 0.78, -0.26], size: [0.3, 0.05, 0.22], c: CLOTH[2] },
      ...[-0.8, 0, 0.8].flatMap((x) => [...chair(x, -0.72), ...chair(x, 0.72, true)]),
    ]),
    diningTable: M([
      { at: [0, 0.7, 0], size: [1.4, 0.06, 0.8], c: WHITE },
      { at: [0, 0, 0], size: [0.1, 0.7, 0.1], c: METAL },
      { at: [0, 0, 0], size: [0.8, 0.04, 0.5], c: METAL },
      ...[-0.36, 0.36].flatMap((x) => [...chair(x, -0.66, false, CLOTH[3]), ...chair(x, 0.66, true, CLOTH[3])]),
      { at: [-0.35, 0.76, 0.16], size: [0.36, 0.03, 0.26], c: METAL },
    ]),
    counter: M([
      { at: [0, 0, 0], size: [3, 0.95, 0.8], c: WHITE },
      { at: [0, 0.95, 0], size: [3, 0.05, 0.9], c: METAL },
      ...[-1, 0, 1].map((x, i) => ({
        at: [x, 1, 0],
        size: [0.7, 0.08, 0.5],
        c: [
          [0.55, 0.2, 0.05],
          [0.2, 0.35, 0.06],
          [0.6, 0.45, 0.12],
        ][i],
      })),
      { at: [0, 1.42, 0.3], size: [3, 0.04, 0.3], c: idx('glass', 13) },
      { at: [0, 1.95, -0.2], size: [2.8, 0.32, 0.06], c: CLOTH[1], glow: 0.25 },
    ]),
    hoop: M([
      { at: [0, 0, -0.5], size: [0.3, 3, 0.3], c: METAL },
      { at: [0, 2.9, -0.2], size: [0.12, 0.12, 0.7], c: METAL },
      { at: [0, 2.35, 0.1], size: [1.8, 1.05, 0.05], c: WHITE },
      { at: [0, 2.5, 0.13], size: [0.6, 0.45, 0.02], c: CLOTH[1] },
      ...[
        [0, 0.72, 0.5, 0.04],
        [0, 0.24, 0.5, 0.04],
        [-0.24, 0.48, 0.04, 0.5],
        [0.24, 0.48, 0.04, 0.5],
      ].map(([x, z, w, d]) => ({ at: [x, 2.45, z], size: [w, 0.04, d], c: [0.75, 0.2, 0.03] })),
    ]),
    seat: M([
      { at: [0, 0, 0], size: [0.1, 0.42, 0.3], c: METAL },
      { at: [0, 0.42, 0.04], size: [0.52, 0.12, 0.5], c: CLOTH[1] },
      { at: [0, 0.5, -0.22], size: [0.54, 0.62, 0.1], c: CLOTH[1] },
      ...[-0.3, 0.3].map((x) => ({ at: [x, 0.4, 0], size: [0.06, 0.26, 0.46], c: WOOD_D })),
    ]),
    stage: M([{ at: [0, 0, 0], size: [3, 0.35, 3], c: WOOD_D }]),
    reception: M([
      { at: [0, 0, 0], size: [0.8, 1.05, 3], c: WOOD_D },
      { at: [0, 1.05, 0], size: [0.95, 0.06, 3.1], c: WHITE },
      { at: [0.05, 1.12, 0.5], size: [0.05, 0.36, 0.55], c: DARK },
    ]),
    sofa: M([
      { at: [0, 0.1, 0], size: [1.9, 0.35, 0.85], c: CLOTH[0] },
      { at: [0, 0.45, -0.34], size: [1.9, 0.45, 0.2], c: CLOTH[0] },
      ...[-0.9, 0.9].map((x) => ({ at: [x, 0.3, 0], size: [0.18, 0.36, 0.85], c: CLOTH[0] })),
    ]),
    stool: M([
      { at: [0, 0.4, 0], size: [1.5, 0.08, 0.42], c: WOOD },
      ...[-0.6, 0.6].map((x) => ({ at: [x, 0, 0], size: [0.08, 0.4, 0.36], c: METAL })),
    ]),
    plant: M(modelBoxes(models.items.plant, { gain: 1.8 })), // Poly Haven，CC0
    exhibit: M([
      { at: [0, 0, 0], size: [1, 0.95, 1], c: WHITE },
      { at: [0, 0.95, 0], size: [0.3, 0.1, 0.3], c: DARK },
      { at: [0, 1.05, 0], size: [0.34, 0.3, 0.34], c: idx('roof_metal', 2) },
      { at: [0, 1.35, 0], size: [0.2, 0.24, 0.2], c: idx('roof_metal', 3) },
    ]),
    ceilingLamp: M(
      [
        { at: [0, 0, 0], size: [1.4, 0.07, 0.3], c: LAMP, tile: 'lamp', glow: 1 },
        { at: [0, 0.07, 0], size: [1.5, 0.05, 0.4], c: METAL },
      ],
      45,
    ),
    exitSign: M([
      { at: [0, 0, 0], size: [0.7, 0.28, 0.05], c: [0.02, 0.45, 0.15], glow: 0.45 },
      { at: [0, 0.1, 0], size: [0.42, 0.08, 0.07], c: WHITE, glow: 0.6 },
    ]),
  };
}
