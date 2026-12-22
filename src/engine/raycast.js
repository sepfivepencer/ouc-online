// 体素射线（DDA，Amanatides & Woo）：找第一个实心方块。用于镜头防穿墙和点选。
import { isSolid } from './palette.js';

/**
 * @param {import('./world.js').World} world
 * @param {{x:number,y:number,z:number}} o 起点
 * @param {{x:number,y:number,z:number}} d 单位方向
 * @param {number} maxDist
 * @param {(v:number)=>boolean} [hitTest]
 * @returns {{dist:number, x:number, y:number, z:number, block:number, normal:[number,number,number]}|null}
 */
export function raycastVoxels(world, o, d, maxDist, hitTest = isSolid) {
  let x = Math.floor(o.x),
    y = Math.floor(o.y),
    z = Math.floor(o.z);
  const sx = Math.sign(d.x),
    sy = Math.sign(d.y),
    sz = Math.sign(d.z);
  const tdx = sx ? Math.abs(1 / d.x) : Infinity,
    tdy = sy ? Math.abs(1 / d.y) : Infinity,
    tdz = sz ? Math.abs(1 / d.z) : Infinity;
  const frac = (v, s) => (s > 0 ? Math.floor(v) + 1 - v : v - Math.floor(v));
  let tx = sx ? frac(o.x, sx) * tdx : Infinity,
    ty = sy ? frac(o.y, sy) * tdy : Infinity,
    tz = sz ? frac(o.z, sz) * tdz : Infinity;
  let t = 0;
  let normal = [0, 0, 0];
  while (t <= maxDist) {
    const v = y < 0 ? 255 : world.get(x, y, z);
    if (v && (v === 255 || hitTest(v))) return { dist: t, x, y, z, block: v, normal };
    if (tx < ty && tx < tz) {
      x += sx;
      t = tx;
      tx += tdx;
      normal = [-sx, 0, 0];
    } else if (ty < tz) {
      y += sy;
      t = ty;
      ty += tdy;
      normal = [0, -sy, 0];
    } else {
      z += sz;
      t = tz;
      tz += tdz;
      normal = [0, 0, -sz];
    }
  }
  return null;
}
