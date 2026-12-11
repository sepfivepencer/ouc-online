// 方块角色皮肤的 UV 布局（社区通用的 64×64 格式，兼容旧的 64×32）。
// 每个部件是一个盒子，皮肤上按 (u, v) 起点展开：
//   顶 (u+d, v) w×d · 底 (u+d+w, v) w×d
//   右侧 (u, v+d) d×h · 正面 (u+d, v+d) w×h · 左侧 (u+d+w, v+d) d×h · 背面 (u+2d+w, v+d) w×h
// 尺寸单位是皮肤像素；角色总高 32 像素。

/** @typedef {{name:string, size:[number,number,number], uv:[number,number], overlayUv?:[number,number], pivot:[number,number,number], offset:[number,number,number]}} Part */

/**
 * @param {boolean} slim 细手臂（3 像素宽）
 * @returns {Part[]}  pivot = 关节位置（相对脚底中心），offset = 盒子中心相对关节
 */
export function partsFor(slim) {
  const aw = slim ? 3 : 4;
  return [
    { name: 'head', size: [8, 8, 8], uv: [0, 0], overlayUv: [32, 0], pivot: [0, 24, 0], offset: [0, 4, 0] },
    { name: 'body', size: [8, 12, 4], uv: [16, 16], overlayUv: [16, 32], pivot: [0, 24, 0], offset: [0, -6, 0] },
    // 角色朝 +z；角色的右手在 -x 一侧
    { name: 'rightArm', size: [aw, 12, 4], uv: [40, 16], overlayUv: [40, 32], pivot: [-(4 + aw / 2), 22, 0], offset: [0, -4, 0] },
    { name: 'leftArm', size: [aw, 12, 4], uv: [32, 48], overlayUv: [48, 48], pivot: [4 + aw / 2, 22, 0], offset: [0, -4, 0] },
    { name: 'rightLeg', size: [4, 12, 4], uv: [0, 16], overlayUv: [0, 32], pivot: [-2, 12, 0], offset: [0, -6, 0] },
    { name: 'leftLeg', size: [4, 12, 4], uv: [16, 48], overlayUv: [0, 48], pivot: [2, 12, 0], offset: [0, -6, 0] }
  ];
}

/**
 * 盒子 6 个面在皮肤上的矩形，顺序和 THREE.BoxGeometry 一致：+x, -x, +y, -y, +z, -z。
 * 返回 [x0, y0, x1, y1]（像素）；x0>x1 或 y0>y1 表示翻转。
 */
export function boxFaces([u, v], [w, h, d]) {
  return [
    [u + d + w, v + d, u + 2 * d + w, v + d + h], // +x：角色左侧
    [u, v + d, u + d, v + d + h],                 // -x：角色右侧
    [u + d, v, u + d + w, v + d],                 // +y：顶
    [u + d + w, v + d, u + d + 2 * w, v],         // -y：底（上下翻转）
    [u + d, v + d, u + d + w, v + d + h],         // +z：正面
    [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h] // -z：背面
  ];
}

/**
 * 把旧的 64×32 皮肤转换成 64×64：左手、左腿复制右侧并镜像，叠加层留空。
 * @param {Uint8ClampedArray} src 64×32 RGBA
 * @returns {Uint8ClampedArray} 64×64 RGBA
 */
export function upgradeLegacySkin(src) {
  const out = new Uint8ClampedArray(64 * 64 * 4);
  out.set(src.subarray(0, 64 * 32 * 4));
  const copyMirror = (sx, sy, dx, dy, w, h) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((sy + y) * 64 + sx + (w - 1 - x)) * 4, d = ((dy + y) * 64 + dx + x) * 4;
      for (let c = 0; c < 4; c++) out[d + c] = src[s + c];
    }
  };
  // 部件起点 (u,v) + 4×12×4 的展开：逐个面镜像
  const mirrorPart = (su, sv, du, dv) => {
    copyMirror(su + 4, sv, du + 4, dv, 4, 4);       // 顶
    copyMirror(su + 8, sv, du + 8, dv, 4, 4);       // 底
    copyMirror(su + 8, sv + 4, du, dv + 4, 4, 12);  // 外侧 <-> 内侧互换
    copyMirror(su + 4, sv + 4, du + 4, dv + 4, 4, 12); // 正面
    copyMirror(su, sv + 4, du + 8, dv + 4, 4, 12);
    copyMirror(su + 12, sv + 4, du + 12, dv + 4, 4, 12); // 背面
  };
  mirrorPart(0, 16, 16, 48);  // 腿
  mirrorPart(40, 16, 32, 48); // 手臂
  return out;
}

/** 细手臂检测：经典模型在 (54, 20) 处有像素，细手臂模型那里是透明的 */
export function detectSlim(rgba64) {
  return rgba64[(20 * 64 + 54) * 4 + 3] === 0;
}
