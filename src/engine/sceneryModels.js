// 室外小物件的模型（小方盒拼成）。庭院灯、野餐桌、礁石由 Poly Haven 的 CC0 模型转成，其余手工搭，颜色用共享调色板编号。
import { boxGeometry, modelBoxes } from './boxModel.js';
import models from '../../data/assets/models.json';
import { idx } from './palette.js';

const METAL = idx('metal', 0),
  METAL_L = idx('metal', 11),
  WOOD = idx('wood', 3),
  LAMP = idx('lamp', 1),
  RUBBER = idx('metal', 6);
const LEAF = [idx('foliage', 1), idx('foliage', 3), idx('foliage', 0)];

function bike(frame) {
  // 两个轮子用四段小方块拼成圈
  const wheel = (z) =>
    [
      [0, 0.02, 0.34, 0.07],
      [0, 0.6, 0.34, 0.07],
    ]
      .map(([x, y, l, h]) => ({ at: [x, y, z], size: [0.05, h, l], c: RUBBER }))
      .concat([-0.29, 0.29].map((o) => ({ at: [0, 0.16, z + o], size: [0.05, 0.37, 0.07], c: RUBBER })))
      .concat([{ at: [0, 0.33, z], size: [0.09, 0.05, 0.05], c: METAL_L }]);
  return [
    ...wheel(-0.52),
    ...wheel(0.52),
    { at: [0, 0.56, 0.02], size: [0.06, 0.07, 0.8], c: frame },
    { at: [0, 0.33, -0.26], size: [0.05, 0.06, 0.5], c: frame },
    { at: [0, 0.34, -0.18], size: [0.06, 0.56, 0.07], c: frame },
    { at: [0, 0.36, 0.44], size: [0.06, 0.66, 0.07], c: frame },
    { at: [0, 0.9, -0.2], size: [0.16, 0.07, 0.28], c: RUBBER },
    { at: [0, 1.0, 0.42], size: [0.52, 0.05, 0.06], c: METAL_L },
    { at: [0, 0.72, 0.7], size: [0.3, 0.22, 0.24], c: METAL_L },
  ];
}

/** 庭院灯的灯罩高度范围 */
const lampGlow = (y) => (y > 2.9 && y < 3.4 ? 1.6 : 0);

/** 名称 -> 几何体 + 显示半径 + 是否投影 + 是否随风摆 */
export function sceneryModels() {
  const M = (boxes, radius, opts) => ({ geometry: boxGeometry(boxes), radius, ...opts });
  return {
    lamp: M(
      [
        { at: [0, 0, 0], size: [0.34, 0.3, 0.34], c: METAL },
        { at: [0, 0.3, 0], size: [0.13, 5.4, 0.13], c: METAL },
        { at: [0, 5.6, 0.5], size: [0.1, 0.1, 1.1], c: METAL },
        { at: [0, 5.5, 1.05], size: [0.3, 0.12, 0.62], c: METAL },
        { at: [0, 5.42, 1.05], size: [0.24, 0.08, 0.54], c: LAMP, tile: 'lamp', glow: 1.6 },
      ],
      260,
      { shadow: true },
    ),
    lampSmall: M(modelBoxes(models.items.lampSmall, { glow: lampGlow }), 200, { shadow: true }),
    picnic: M(modelBoxes(models.items.picnic, { gain: 1.8 }), 120, { shadow: true }),
    bench: M(
      [
        ...[-0.17, 0, 0.17].map((z) => ({ at: [0, 0.42, z], size: [1.7, 0.06, 0.14], c: WOOD, tile: 'plaster' })),
        ...[0.62, 0.82].map((y) => ({ at: [0, y, -0.29], size: [1.7, 0.13, 0.05], c: WOOD })),
        ...[-0.68, 0.68].flatMap((x) => [
          { at: [x, 0, 0], size: [0.08, 0.42, 0.46], c: METAL },
          { at: [x, 0.42, -0.26], size: [0.06, 0.54, 0.06], c: METAL },
        ]),
      ],
      130,
      { shadow: true },
    ),
    bin: M(
      [
        { at: [0, 0.05, 0], size: [0.5, 0.85, 0.42], c: idx('roof_metal', 6) },
        { at: [0, 0.9, 0], size: [0.56, 0.08, 0.48], c: METAL },
        { at: [0, 0.66, 0.22], size: [0.3, 0.12, 0.02], c: RUBBER },
      ],
      110,
      { shadow: true },
    ),
    bike: M(bike(idx('roof_metal', 8)), 110, { shadow: true }),
    bikeShare: M(bike(idx('decor', 3)), 110, { shadow: true }),
    shrub: M(
      [
        { at: [0, 0, 0], size: [0.95, 0.55, 0.95], c: LEAF[2], tile: 'leaves_evergreen' },
        { at: [0.2, 0.4, -0.12], size: [0.62, 0.42, 0.62], c: LEAF[0], tile: 'leaves_evergreen' },
        { at: [-0.3, 0.3, 0.26], size: [0.5, 0.36, 0.5], c: LEAF[1], tile: 'leaves_evergreen' },
      ],
      130,
      { shadow: true },
    ),
    flowerbed: M(
      [
        { at: [0, 0, 0], size: [1.1, 0.22, 1.1], c: idx('trunk', 0) },
        ...[
          [-0.3, -0.3],
          [0.3, -0.28],
          [0, 0.04],
          [-0.32, 0.3],
          [0.3, 0.32],
        ].flatMap(([x, z], i) => [
          { at: [x, 0.2, z], size: [0.26, 0.22, 0.26], c: LEAF[1], tile: 'leaves_evergreen' },
          {
            at: [x, 0.4, z],
            size: [0.18, 0.13, 0.18],
            c: [
              [0.72, 0.05, 0.06],
              [0.85, 0.55, 0.05],
              [0.75, 0.2, 0.4],
              [0.8, 0.75, 0.8],
              [0.4, 0.12, 0.6],
            ][i],
          },
        ]),
      ],
      110,
    ),
    lotusLeaf: M(
      [
        { at: [0, 0.1, 0], size: [0.03, 0.3, 0.03], c: LEAF[2], tile: 'leaves' },
        { at: [0, 0.38, 0], size: [0.82, 0.04, 0.56], c: LEAF[1], tile: 'grass_top' },
        { at: [0, 0.385, 0], size: [0.56, 0.04, 0.82], c: LEAF[1], tile: 'grass_top' },
      ],
      150,
      { sway: true },
    ),
    lotus: M(
      [
        { at: [0, 0.1, 0], size: [0.03, 0.6, 0.03], c: LEAF[2], tile: 'leaves' },
        { at: [0, 0.7, 0], size: [0.3, 0.16, 0.3], c: [0.8, 0.22, 0.38] },
        { at: [0, 0.82, 0], size: [0.18, 0.16, 0.18], c: [0.88, 0.48, 0.58] },
        { at: [0.3, 0.34, 0.2], size: [0.7, 0.04, 0.7], c: LEAF[1], tile: 'grass_top' },
      ],
      150,
      { sway: true },
    ),
    reed: M(
      [
        [0, 0, 1.5],
        [0.18, 0.12, 1.2],
        [-0.16, 0.1, 1.35],
        [0.06, -0.2, 1.1],
      ].flatMap(([x, z, h]) => [
        { at: [x, 0, z], size: [0.05, h, 0.05], c: LEAF[1], tile: 'grass_top' },
        { at: [x, h, z], size: [0.09, 0.26, 0.09], c: idx('trunk', 11) },
      ]),
      120,
      { sway: true },
    ),
    rock: M(modelBoxes(models.items.rock, { gain: 2.6 }), 420, { shadow: true }),
  };
}
