// 室内家具模型（小方盒拼成，单位米，原点在底面中心）。正面朝 +z。
import { boxGeometry } from '../engine/boxModel.js';
import { idx } from '../engine/palette.js';

const WOOD = idx('wood', 4), WOOD_D = idx('wood', 3), METAL = idx('metal', 3), WHITE = idx('stone', 3), DARK = idx('metal', 2), LEAF = idx('foliage', 3), LAMP = idx('lamp', 1);
const CLOTH = [[.06, .16, .36], [.42, .07, .06], [.08, .28, .14], [.55, .38, .10], [.24, .10, .30]];
const legs = (w, d, h, c = METAL, t = .05) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ at: [a * (w / 2 - t), 0, b * (d / 2 - t)], size: [t, h, t], c }));
const move = (list, x, z, y = 0) => list.map((b) => ({ ...b, at: [b.at[0] + x, b.at[1] + y, b.at[2] + z] }));
/** 椅子，靠背在 -z 一侧（人朝 +z 坐）；flip 时相反 */
const chair = (x, z, flip = false, c = CLOTH[0]) => move([...legs(.42, .42, .44), { at: [0, .44, 0], size: [.44, .05, .44], c }, { at: [0, .55, flip ? .2 : -.2], size: [.42, .4, .05], c }], x, z);
const books = (y) => Array.from({ length: 13 }, (_, i) => ({ at: [-1.32 + i * .22, y, 0], size: [.17, .26 + ((i * 7) % 5) * .025, .52], c: CLOTH[(i * 3 + Math.round(y * 5)) % 5] }));

export function furnitureModels() {
  const M = (boxes, radius = 60) => ({ geometry: boxGeometry(boxes), radius, shadow: true });
  return {
    desk: M([...move(legs(.95, .45, .7), 0, .22), { at: [0, .7, .22], size: [1, .05, .5], c: WOOD }, { at: [0, .5, .22], size: [.9, .04, .4], c: METAL }, ...chair(0, -.3)]),
    officeDesk: M([...legs(1.6, .7, .7), { at: [0, .7, 0], size: [1.7, .05, .75], c: WOOD }, { at: [.55, .1, 0], size: [.45, .6, .6], c: WHITE }, { at: [-.1, .78, -.12], size: [.62, .38, .04], c: DARK }, { at: [-.1, .75, -.12], size: [.1, .1, .1], c: DARK }, { at: [-.1, .75, .16], size: [.42, .02, .15], c: METAL }]),
    blackboard: M([{ at: [0, 0, 0], size: [4.2, 1.35, .06], c: [.012, .06, .035] }, { at: [0, -.06, .03], size: [4.3, .07, .14], c: WOOD_D }, { at: [0, 1.35, 0], size: [4.3, .06, .08], c: WOOD_D }, { at: [-.9, .85, .035], size: [1.3, .04, .01], c: WHITE }, { at: [-1.1, .65, .035], size: [.9, .04, .01], c: WHITE }, { at: [.9, .7, .035], size: [.9, .04, .01], c: WHITE }]),
    lectern: M([{ at: [0, 0, 0], size: [.7, 1.05, .5], c: WOOD_D }, { at: [0, 1.05, .03], size: [.8, .06, .6], c: WOOD }]),
    bunk: M([
      // 上床下桌，长边沿 x（2 米），正面朝 +z
      ...legs(2, .95, 1.62, METAL, .06), { at: [0, 1.5, 0], size: [2, .1, .95], c: METAL }, { at: [0, 1.6, 0], size: [1.92, .14, .88], c: WHITE }, { at: [.25, 1.72, 0], size: [1.4, .1, .9], c: CLOTH[0] }, { at: [-.74, 1.72, 0], size: [.36, .12, .6], c: WHITE },
      { at: [-.3, .7, -.12], size: [1.3, .05, .65], c: WOOD }, { at: [.72, 0, -.05], size: [.52, 1.46, .8], c: WOOD }, { at: [-.3, 1.05, -.36], size: [1.3, .04, .2], c: WOOD }, ...[-.7, -.5, -.3].map((x, i) => ({ at: [x, 1.09, -.36], size: [.14, .24, .16], c: CLOTH[i + 1] })), ...chair(-.3, .28, true)
    ]),
    wardrobe: M([{ at: [0, 0, 0], size: [.92, 1.95, .6], c: WOOD }, { at: [0, .1, .305], size: [.02, 1.7, .01], c: DARK }, { at: [.1, 1, .32], size: [.03, .2, .03], c: METAL }]),
    bookshelf: M([{ at: [0, 0, 0], size: [3, .1, .6], c: WOOD_D }, ...[.1, .53, .96, 1.39, 1.82].map((y) => ({ at: [0, y, 0], size: [3, .04, .6], c: WOOD_D })), ...[-1.48, 0, 1.48].map((x) => ({ at: [x, 0, 0], size: [.05, 1.9, .62], c: WOOD_D })), { at: [0, .1, 0], size: [2.95, 1.75, .03], c: WOOD_D }, ...[.14, .57, 1.0, 1.43].flatMap(books)]),
    readTable: M([...legs(2.6, .95, .72, WOOD_D, .08), { at: [0, .72, 0], size: [2.8, .06, 1], c: WOOD }, { at: [0, .78, 0], size: [2.4, .3, .03], c: WHITE }, { at: [0, 1.1, 0], size: [2.2, .06, .16], c: LAMP, tile: 'lamp', glow: .7 }, { at: [-.7, .78, .28], size: [.3, .04, .22], c: CLOTH[1] }, { at: [.6, .78, -.26], size: [.3, .05, .22], c: CLOTH[2] }, ...[-.8, 0, .8].flatMap((x) => [...chair(x, -.72), ...chair(x, .72, true)])]),
    diningTable: M([{ at: [0, .7, 0], size: [1.4, .06, .8], c: WHITE }, { at: [0, 0, 0], size: [.1, .7, .1], c: METAL }, { at: [0, 0, 0], size: [.8, .04, .5], c: METAL }, ...[-.36, .36].flatMap((x) => [...chair(x, -.66, false, CLOTH[3]), ...chair(x, .66, true, CLOTH[3])]), { at: [-.35, .76, .16], size: [.36, .03, .26], c: METAL }]),
    counter: M([{ at: [0, 0, 0], size: [3, .95, .8], c: WHITE }, { at: [0, .95, 0], size: [3, .05, .9], c: METAL }, ...[-1, 0, 1].map((x, i) => ({ at: [x, 1, 0], size: [.7, .08, .5], c: [[.55, .2, .05], [.2, .35, .06], [.6, .45, .12]][i] })), { at: [0, 1.42, .3], size: [3, .04, .3], c: idx('glass', 13) }, { at: [0, 1.95, -.2], size: [2.8, .32, .06], c: CLOTH[1], glow: .25 }]),
    hoop: M([{ at: [0, 0, -.5], size: [.3, 3, .3], c: METAL }, { at: [0, 2.9, -.2], size: [.12, .12, .7], c: METAL }, { at: [0, 2.35, .1], size: [1.8, 1.05, .05], c: WHITE }, { at: [0, 2.5, .13], size: [.6, .45, .02], c: CLOTH[1] }, ...[[0, .72, .5, .04], [0, .24, .5, .04], [-.24, .48, .04, .5], [.24, .48, .04, .5]].map(([x, z, w, d]) => ({ at: [x, 2.45, z], size: [w, .04, d], c: [.75, .2, .03] }))]),
    seat: M([{ at: [0, 0, 0], size: [.1, .42, .3], c: METAL }, { at: [0, .42, .04], size: [.52, .12, .5], c: CLOTH[1] }, { at: [0, .5, -.22], size: [.54, .62, .1], c: CLOTH[1] }, ...[-.3, .3].map((x) => ({ at: [x, .4, 0], size: [.06, .26, .46], c: WOOD_D }))]),
    stage: M([{ at: [0, 0, 0], size: [3, .35, 3], c: WOOD_D }]),
    reception: M([{ at: [0, 0, 0], size: [.8, 1.05, 3], c: WOOD_D }, { at: [0, 1.05, 0], size: [.95, .06, 3.1], c: WHITE }, { at: [.05, 1.12, .5], size: [.05, .36, .55], c: DARK }]),
    sofa: M([{ at: [0, .1, 0], size: [1.9, .35, .85], c: CLOTH[0] }, { at: [0, .45, -.34], size: [1.9, .45, .2], c: CLOTH[0] }, ...[-.9, .9].map((x) => ({ at: [x, .3, 0], size: [.18, .36, .85], c: CLOTH[0] }))]),
    stool: M([{ at: [0, .4, 0], size: [1.5, .08, .42], c: WOOD }, ...[-.6, .6].map((x) => ({ at: [x, 0, 0], size: [.08, .4, .36], c: METAL }))]),
    plant: M([{ at: [0, 0, 0], size: [.42, .42, .42], c: WHITE }, { at: [0, .4, 0], size: [.08, .5, .08], c: idx('trunk', 1) }, { at: [0, .75, 0], size: [.72, .5, .72], c: LEAF }, { at: [.05, 1.2, 0], size: [.45, .35, .45], c: idx('foliage', 5) }]),
    exhibit: M([{ at: [0, 0, 0], size: [1, .95, 1], c: WHITE }, { at: [0, .95, 0], size: [.3, .1, .3], c: DARK }, { at: [0, 1.05, 0], size: [.34, .3, .34], c: idx('roof_metal', 2) }, { at: [0, 1.35, 0], size: [.2, .24, .2], c: idx('roof_metal', 3) }]),
    ceilingLamp: M([{ at: [0, 0, 0], size: [1.4, .07, .3], c: LAMP, tile: 'lamp', glow: 1 }, { at: [0, .07, 0], size: [1.5, .05, .4], c: METAL }], 45),
    exitSign: M([{ at: [0, 0, 0], size: [.7, .28, .05], c: [.02, .45, .15], glow: .45 }, { at: [0, .1, 0], size: [.42, .08, .07], c: WHITE, glow: .6 }])
  };
}
