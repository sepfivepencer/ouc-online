// 室外小物件的模型（小方盒拼成）。颜色用共享调色板编号。
import { boxGeometry } from './boxModel.js';
import { idx } from './palette.js';

const METAL = idx('metal', 0), METAL_L = idx('metal', 11), WOOD = idx('wood', 3), LAMP = idx('lamp', 1), RUBBER = idx('metal', 6);
const LEAF = [idx('foliage', 1), idx('foliage', 3), idx('foliage', 0)];
const ROCK = idx('stone', 15);

function bike(frame) {
  // 两个轮子用四段小方块拼成圈
  const wheel = (z) => [[0, 0.02, .34, .07], [0, 0.6, .34, .07]].map(([x, y, l, h]) => ({ at: [x, y, z], size: [.05, h, l], c: RUBBER }))
    .concat([-.29, .29].map((o) => ({ at: [0, .16, z + o], size: [.05, .37, .07], c: RUBBER })))
    .concat([{ at: [0, .33, z], size: [.09, .05, .05], c: METAL_L }]);
  return [
    ...wheel(-.52), ...wheel(.52),
    { at: [0, .56, .02], size: [.06, .07, .8], c: frame }, { at: [0, .33, -.26], size: [.05, .06, .5], c: frame },
    { at: [0, .34, -.18], size: [.06, .56, .07], c: frame }, { at: [0, .36, .44], size: [.06, .66, .07], c: frame },
    { at: [0, .9, -.2], size: [.16, .07, .28], c: RUBBER }, { at: [0, 1.0, .42], size: [.52, .05, .06], c: METAL_L },
    { at: [0, .72, .7], size: [.3, .22, .24], c: METAL_L }
  ];
}

/** 名称 -> 几何体 + 显示半径 + 是否投影 + 是否随风摆 */
export function sceneryModels() {
  const M = (boxes, radius, opts) => ({ geometry: boxGeometry(boxes), radius, ...opts });
  return {
    lamp: M([
      { at: [0, 0, 0], size: [.34, .3, .34], c: METAL }, { at: [0, .3, 0], size: [.13, 5.4, .13], c: METAL },
      { at: [0, 5.6, .5], size: [.1, .1, 1.1], c: METAL }, { at: [0, 5.5, 1.05], size: [.3, .12, .62], c: METAL },
      { at: [0, 5.42, 1.05], size: [.24, .08, .54], c: LAMP, tile: 'lamp', glow: 1.6 }
    ], 260, { shadow: true }),
    lampSmall: M([
      { at: [0, 0, 0], size: [.26, .2, .26], c: METAL }, { at: [0, .2, 0], size: [.1, 2.7, .1], c: METAL },
      { at: [0, 2.9, 0], size: [.32, .42, .32], c: LAMP, tile: 'lamp', glow: 1.6 }, { at: [0, 3.32, 0], size: [.44, .1, .44], c: METAL }
    ], 200, { shadow: true }),
    bench: M([
      ...[-.17, 0, .17].map((z) => ({ at: [0, .42, z], size: [1.7, .06, .14], c: WOOD, tile: 'plaster' })),
      ...[.62, .82].map((y) => ({ at: [0, y, -.29], size: [1.7, .13, .05], c: WOOD })),
      ...[-.68, .68].flatMap((x) => [{ at: [x, 0, 0], size: [.08, .42, .46], c: METAL }, { at: [x, .42, -.26], size: [.06, .54, .06], c: METAL }])
    ], 130, { shadow: true }),
    bin: M([{ at: [0, .05, 0], size: [.5, .85, .42], c: idx('roof_metal', 6) }, { at: [0, .9, 0], size: [.56, .08, .48], c: METAL }, { at: [0, .66, .22], size: [.3, .12, .02], c: RUBBER }], 110, { shadow: true }),
    bike: M(bike(idx('roof_metal', 8)), 110, { shadow: true }),
    bikeShare: M(bike(idx('decor', 3)), 110, { shadow: true }),
    shrub: M([
      { at: [0, 0, 0], size: [.95, .55, .95], c: LEAF[2], tile: 'leaves_evergreen' }, { at: [.2, .4, -.12], size: [.62, .42, .62], c: LEAF[0], tile: 'leaves_evergreen' },
      { at: [-.3, .3, .26], size: [.5, .36, .5], c: LEAF[1], tile: 'leaves_evergreen' }
    ], 130, { shadow: true }),
    flowerbed: M([
      { at: [0, 0, 0], size: [1.1, .22, 1.1], c: idx('trunk', 0) },
      ...[[-.3, -.3], [.3, -.28], [0, .04], [-.32, .3], [.3, .32]].flatMap(([x, z], i) => [
        { at: [x, .2, z], size: [.26, .22, .26], c: LEAF[1], tile: 'leaves_evergreen' },
        { at: [x, .4, z], size: [.18, .13, .18], c: [[.72, .05, .06], [.85, .55, .05], [.75, .2, .4], [.8, .75, .8], [.4, .12, .6]][i] }
      ])
    ], 110),
    lotusLeaf: M([{ at: [0, .1, 0], size: [.03, .3, .03], c: LEAF[2], tile: 'leaves' }, { at: [0, .38, 0], size: [.82, .04, .56], c: LEAF[1], tile: 'grass_top' }, { at: [0, .385, 0], size: [.56, .04, .82], c: LEAF[1], tile: 'grass_top' }], 150, { sway: true }),
    lotus: M([
      { at: [0, .1, 0], size: [.03, .6, .03], c: LEAF[2], tile: 'leaves' }, { at: [0, .7, 0], size: [.3, .16, .3], c: idx('foliage', 13), tile: 'leaves_blossom' },
      { at: [0, .82, 0], size: [.18, .16, .18], c: idx('foliage', 13), tile: 'leaves_blossom' }, { at: [.3, .34, .2], size: [.7, .04, .7], c: LEAF[1], tile: 'grass_top' }
    ], 150, { sway: true }),
    reed: M([[0, 0, 1.5], [.18, .12, 1.2], [-.16, .1, 1.35], [.06, -.2, 1.1]].flatMap(([x, z, h]) => [
      { at: [x, 0, z], size: [.05, h, .05], c: LEAF[1], tile: 'grass_top' }, { at: [x, h, z], size: [.09, .26, .09], c: idx('trunk', 11) }
    ]), 120, { sway: true }),
    rock: M([
      { at: [0, 0, 0], size: [1.7, .7, 1.3], c: ROCK, tile: 'stone' }, { at: [.35, .5, .1], size: [.95, .6, .8], c: idx('stone', 14), tile: 'stone' }, { at: [-.6, .2, .5], size: [.8, .55, .7], c: idx('paving', 10), tile: 'stone' }
    ], 420, { shadow: true })
  };
}
