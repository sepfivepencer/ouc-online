// 身体：躯干、衣服、四肢、鞋、书包。每个形状都写在所属关节的局部坐标里（关节在原点）。
import * as THREE from 'three';
import { Builder, ball, tube, loft, surface, smooth, mix } from './shapes.js';

/** 骨架尺寸（米）。角色朝 +z，右手在 -x 一侧 */
export const RIG = {
  hipY: 0.76,
  neck: 0.555,
  headUp: 0.245,
  headScale: 0.8, // 颈、肩相对髋；头比真人大一圈
  shoulder: [0.205, 0.42],
  upperArm: 0.225,
  foreArm: 0.21,
  leg: 0.096,
  thigh: 0.345,
  shin: 0.325,
};
/** 脚踝离地高度 */
export const ANKLE = RIG.hipY - RIG.thigh - RIG.shin;

const shade = (hex, l) => new THREE.Color(hex).offsetHSL(0, 0, l);
const contrast = (hex) => {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.45 ? '#2f5fae' : '#f4f4f0';
};
const torso = loft([
  [-0.06, 0.115, 0.085],
  [0.02, 0.17, 0.128],
  [0.15, 0.16, 0.122],
  [0.3, 0.19, 0.138],
  [0.4, 0.207, 0.132],
  [0.475, 0.165, 0.108],
  [0.52, 0.08, 0.075],
]);
/** 裙摆、衣摆越往下越跟着大腿走。骨头：[躯干, 右腿, 左腿] */
const drape = (y0, y1, max) => (x, y) => {
  const w = max * smooth(y0, y1, y),
    l = smooth(-0.07, 0.07, x);
  return [1 - w, w * (1 - l), w * l];
};

/** bones = [躯干, 右髋, 左髋] */
export function buildTorso(bones, a, mats) {
  const b = new Builder(0),
    col = a.topColor,
    dark = shade(col, -0.07),
    alt = contrast(col);
  const on = (x, y, l = 0.004) => [x, y, torso.front(x, y) + l];
  const out = (p) => [p.x * 0.6, 0, p.z];
  b.add(
    tube(
      [
        [0, 0.44, 0],
        [0, 0.62, 0.004],
      ],
      () => 0.068,
    ),
    a.skin,
  );
  // 裤腰，抬手时不露空
  b.add(torso.geo(-0.004, -0.06, 0.1), a.bottomColor, { weights: drape(0.02, -0.1, 0.5) });
  const hem = a.top === 'coat' ? 0.04 : 0;
  b.add(torso.geo(0.012, hem, 0.515), a.top === 'coat' ? '#f6f6f3' : col);
  const band = (y, r, l, c) =>
    b.add(
      surface(
        48,
        10,
        (u, v) => {
          const t = v * Math.PI * 2;
          const p = torso.point(u * Math.PI * 2, y, l + r * 0.6 * Math.cos(t));
          p[1] += r * Math.sin(t);
          return p;
        },
        { wrapU: true, ref: [0, y, 0] },
      ),
      c,
    );
  const collar = (c, r = 0.017, y = 0.5, l = 0.012) => band(y, r, l, c);

  if (a.top === 'hoodie') {
    band(0.02, 0.026, 0.012, dark);
    // 帽子搭在背后
    b.add(
      tube(
        [
          [0.1, 0.5, 0.055],
          [0.135, 0.505, -0.03],
          [0.09, 0.485, -0.115],
          [0, 0.465, -0.145],
          [-0.09, 0.485, -0.115],
          [-0.135, 0.505, -0.03],
          [-0.1, 0.5, 0.055],
        ],
        (t) => mix(0.03, 0.052, Math.sin(Math.PI * t)),
        { segs: 30, sides: 14 },
      ),
      dark,
    );
    b.add(
      tube(
        [
          [-0.1, 0.5, 0.05],
          [-0.05, 0.47, 0.105],
          [0, 0.455, 0.12],
          [0.05, 0.47, 0.105],
          [0.1, 0.5, 0.05],
        ],
        () => 0.022,
        { segs: 20 },
      ),
      dark,
    );
    // 前袋、抽绳
    b.add(
      surface(16, 8, (u, v) => {
        const w = mix(0.105, 0.07, v),
          x = mix(-w, w, u);
        return on(x, mix(0.055, 0.17, v), 0.012 + 0.012 * Math.min(1, 5 * Math.min(u, 1 - u, v * 1.2, 1.02 - v)));
      }),
      dark,
    );
    for (const s of [-1, 1]) {
      b.add(
        tube([on(s * 0.04, 0.45, 0.022), on(s * 0.045, 0.39, 0.02), on(s * 0.042, 0.325, 0.02)], () => 0.0062, {
          segs: 10,
          sides: 8,
        }),
        '#ffffff',
      );
      b.add(ball(on(s * 0.042, 0.318, 0.02), [0.008, 0.012, 0.008], { seg: 10 }), '#ffffff');
    }
  } else if (a.top === 'jacket') {
    band(0.02, 0.024, 0.012, alt);
    b.add(
      surface(48, 4, (u, v) => torso.point(u * Math.PI * 2, mix(0.325, 0.375, v), 0.0145), {
        wrapU: true,
        ref: [0, 0.35, 0],
      }),
      alt,
    );
    b.add(
      tube(
        [0.03, 0.1, 0.17, 0.24, 0.31, 0.38, 0.44, 0.48].map((y) => on(0, y, 0.017)),
        () => [0.008, 0.006],
        { out, sides: 8 },
      ),
      '#d5d8dd',
    );
    collar(dark, 0.026, 0.505, 0.02);
    b.add(ball(on(0, 0.45, 0.026), [0.009, 0.015, 0.006], { seg: 10 }), '#eef0f2');
  } else if (a.top === 'tee') {
    collar(dark, 0.013, 0.503);
    // 胸前三道海浪
    [0, 1].forEach((k) =>
      b.add(
        tube(
          Array.from({ length: 13 }, (_, i) => {
            const x = mix(-0.088, 0.088, i / 12);
            return on(x, 0.31 - k * 0.045 + 0.013 * Math.sin((i / 12) * Math.PI * 4), 0.013);
          }),
          () => [0.0085, 0.005],
          { out, segs: 40, sides: 8 },
        ),
        alt,
      ),
    );
  } else if (a.top === 'shirt') {
    for (const s of [-1, 1])
      b.add(
        tube(
          [
            [s * 0.095, 0.505, -0.02],
            [s * 0.08, 0.5, 0.07],
            [s * 0.022, 0.468, 0.122],
          ],
          (t) => [0.024, 0.01 + 0.004 * t],
          { out: (p) => [p.x, 0.05, p.z], segs: 14 },
        ),
        shade(col, 0.02),
      );
    const tie = contrast(col);
    b.add(ball(on(0, 0.452, 0.014), [0.02, 0.018, 0.014], { seg: 14 }), tie);
    b.add(
      tube([on(0, 0.44, 0.012), on(0, 0.3, 0.015), on(0, 0.15, 0.015)], (t) => [mix(0.014, 0.032, t), 0.007], {
        out,
        cap: 0.35,
      }),
      tie,
    );
    band(0.012, 0.018, 0.013, '#5a3c28');
    b.add(ball(on(0, 0.012, 0.022), [0.022, 0.016, 0.007], { seg: 12 }), '#d9c27a');
  } else {
    // 白大褂：下摆到大腿，前面敞开露出里面的衣服
    const white = '#f6f6f3',
      seam = '#d9dbd6';
    const skirt = (u, v) => {
      const q = mix(0.32, Math.PI * 2 - 0.32, u),
        y = mix(-0.3, 0.1, v);
      const f = 0.06 * (1 - v) ** 1.2;
      return torso.point(q, Math.max(y, 0.02), 0.014 + f).map((n, i) => (i === 1 ? y : n));
    };
    const tail = { weights: drape(0.06, -0.3, 0.85) };
    b.add(surface(44, 10, skirt, { ref: [0, 0, 0] }), white, tail);
    b.add(
      surface(
        44,
        10,
        (u, v) => {
          const p = skirt(u, v);
          return [p[0] * 0.97, p[1], p[2] * 0.96];
        },
        { ref: [0, 0, 0] },
      ),
      seam,
      tail,
    ); // 里衬
    const w = (y) => mix(0.024, 0.062, Math.max(0, Math.min(1, (y - 0.02) / 0.42)));
    b.add(
      surface(12, 16, (u, v) => {
        const y = mix(0.03, 0.485, v),
          x = mix(-1, 1, u) * w(y);
        return on(x, y, 0.0145);
      }),
      a.topColor,
    );
    for (const s of [-1, 1]) {
      b.add(
        tube(
          [
            on(s * 0.026, 0.03, 0.015),
            on(s * w(0.24), 0.24, 0.018),
            on(s * w(0.42), 0.42, 0.018),
            [s * 0.1, 0.51, 0.03],
            [s * 0.05, 0.515, -0.085],
          ],
          (t) => [mix(0.012, 0.026, Math.sin(Math.PI * Math.min(1, t * 1.15))), 0.008],
          { out: (p) => [p.x * 0.5, 0.02, p.z], segs: 26 },
        ),
        seam,
      );
      b.add(
        surface(8, 6, (u, v) => {
          const x = s * mix(0.07, 0.135, u);
          return on(x, mix(0.05, 0.13, v), 0.016 + 0.005 * Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v)));
        }),
        seam,
      );
    }
    b.add(
      tube([on(-0.095, 0.27, 0.022), on(-0.095, 0.34, 0.022)], () => 0.0065, { segs: 8, sides: 8 }),
      '#2f5fae',
    );
  }
  if (a.bottom === 'skirt')
    b.add(
      surface(
        120,
        10,
        (u, v) => {
          const q = u * Math.PI * 2,
            y = mix(0.06, -0.24, v),
            pleat = 0.012 * v * Math.cos(q * 20);
          return torso.point(q, Math.max(0.03, y), 0.006 + 0.085 * v ** 0.9 + pleat).map((n, i) => (i === 1 ? y : n));
        },
        { wrapU: true, ref: [0, -0.05, 0] },
      ),
      a.bottomColor,
      { weights: drape(0.04, -0.22, 0.8) },
    );
  if (a.bottom === 'skirt')
    b.add(
      surface(
        60,
        1,
        (u, v) => {
          const p = torso.point(u * Math.PI * 2, 0.03, 0.09 * v);
          p[1] = -0.235;
          return p;
        },
        { wrapU: true, ref: [0, 1, 0] },
      ),
      shade(a.bottomColor, -0.12),
      { weights: drape(0.04, -0.22, 0.8) },
    );
  if (a.bag === 'backpack') backpack(b, a, on);
  b.build(bones[0], mats, bones);
}

function backpack(b, a, on) {
  const col = a.bagColor,
    dark = shade(col, -0.08);
  const box = loft(
    [
      [0.03, 0.1, 0.05],
      [0.07, 0.135, 0.072],
      [0.25, 0.14, 0.075],
      [0.4, 0.125, 0.066],
      [0.46, 0.085, 0.045],
    ],
    { n: 3.4 },
  );
  const move = (g, z) => g.translate(0, 0, z);
  b.add(move(box.geo(), -0.2), col);
  const pocket = loft(
    [
      [0.06, 0.07, 0.024],
      [0.09, 0.1, 0.034],
      [0.18, 0.1, 0.034],
      [0.215, 0.075, 0.024],
    ],
    { n: 3.2 },
  );
  b.add(move(pocket.geo(), -0.275), dark);
  b.add(
    tube(
      [
        [-0.035, 0.455, -0.2],
        [-0.025, 0.505, -0.2],
        [0.025, 0.505, -0.2],
        [0.035, 0.455, -0.2],
      ],
      () => 0.009,
      { segs: 14, sides: 8 },
    ),
    dark,
  );
  for (const s of [-1, 1])
    b.add(
      tube(
        [
          [s * 0.1, 0.42, -0.14],
          [s * 0.112, 0.515, -0.04],
          on(s * 0.108, 0.42, 0.018),
          on(s * 0.118, 0.27, 0.018),
          [s * 0.185, 0.14, 0.03],
          [s * 0.15, 0.09, -0.14],
        ],
        () => [0.022, 0.009],
        { out: (p) => [p.x * 0.7, Math.max(0, p.y - 0.4) * 3, p.z], segs: 34 },
      ),
      dark,
    );
}

/** 关节两侧各 band 米内平滑过渡，弯曲处是圆的而不是折断的 */
const bend = (y0, band) => (x, y) => {
  const w = smooth(y0 + band, y0 - band, y);
  return [1 - w, w];
};
/** 直的一段，y 从上到下 */
const down = (y0, y1, r, opt) =>
  tube(
    [
      [0, y0, 0],
      [0, (y0 + y1) / 2, 0],
      [0, y1, 0],
    ],
    r,
    { cap: 0.5, even: 0.7, segs: 34, sides: 18, ...opt },
  );

/** 手臂：bones = [肩, 肘, 腕]，形状写在肩关节坐标里 */
export function buildArm(bones, s, a, mats) {
  const E = -RIG.upperArm,
    W = E - RIG.foreArm,
    coat = a.top === 'coat';
  const col = coat ? '#f6f6f3' : a.topColor,
    cuff = coat ? '#d9dbd6' : shade(a.topColor, -0.07);
  const b = new Builder(bend(E, 0.055));
  if (a.top !== 'tee') {
    // 肩膀宽、小臂收一点，袖口堆在手腕上
    b.add(
      down(
        0.056,
        W - 0.005,
        (t) => mix(mix(0.073, 0.062, smooth(0, 0.45, t)), 0.056, smooth(0.45, 1, t)) + 0.006 * smooth(0.8, 0.95, t),
        { cap: 0.75 },
      ),
      col,
    );
    b.add(
      down(W + 0.055, W - 0.01, () => 0.06, { cap: 0.25, segs: 12 }),
      cuff,
      { weights: 1 },
    );
    if (a.top === 'jacket')
      b.add(
        tube(
          [
            [s * 0.066, 0.0, 0],
            [s * 0.063, E / 2, 0],
            [s * 0.0615, E, 0],
            [s * 0.057, W + 0.06, 0],
          ],
          () => [0.014, 0.006],
          { out: () => [s, 0, 0], sides: 8, segs: 30, even: 0.7 },
        ),
        contrast(col),
      );
  } else {
    b.add(
      down(0.056, -0.15, (t) => mix(0.073, 0.076, t), { cap: 0.55, segs: 20 }),
      col,
      { weights: 0 },
    );
    b.add(
      down(-0.12, -0.158, () => 0.078, { cap: 0.15, segs: 10 }),
      cuff,
      { weights: 0 },
    );
    b.add(
      down(0, W - 0.02, (t) => mix(0.056, 0.042, smooth(0.1, 1, t)) + 0.006 * Math.exp(-(((t - 0.62) / 0.14) ** 2))),
      a.skin,
    );
  }
  // 手：手掌 + 四指 + 拇指，自然微握，掌心朝身体
  const hand = (g) => b.add(g.scale(1.22, 1.16, 1.22).translate(0, W, 0), a.skin, { weights: 2 });
  hand(
    tube(
      [
        [0, 0.035, 0],
        [0, -0.02, 0],
      ],
      () => 0.036,
    ),
  );
  hand(ball([0, -0.05, 0.002], [0.032, 0.044, 0.045], { seg: 20 }));
  [-0.033, -0.011, 0.012, 0.034].forEach((z, i) => {
    const l = [0.034, 0.042, 0.045, 0.04][i];
    hand(
      tube(
        [
          [0, -0.062, z],
          [-s * 0.004, -0.085 - l * 0.35, z * 1.02],
          [-s * 0.024, -0.085 - l * 0.7, z],
        ],
        (t) => mix(0.0145, 0.0125, t),
        { segs: 12, sides: 10 },
      ),
    );
  });
  hand(
    tube(
      [
        [-s * 0.006, -0.035, 0.036],
        [-s * 0.016, -0.06, 0.058],
        [-s * 0.02, -0.085, 0.058],
      ],
      (t) => mix(0.0165, 0.0135, t),
      { segs: 12, sides: 10 },
    ),
  );
  b.build(bones[0], mats, bones);
}

/** 腿：bones = [髋, 膝, 踝]，形状写在髋关节坐标里 */
export function buildLeg(bones, s, a, mats) {
  const K = -RIG.thigh,
    A = K - RIG.shin,
    col = a.bottomColor,
    dark = shade(col, -0.06);
  const b = new Builder(bend(K, 0.075));
  if (a.bottom === 'pants') {
    b.add(
      down(
        0.07,
        A + 0.02,
        (t) => mix(mix(0.095, 0.076, smooth(0, 0.5, t)), 0.066, smooth(0.5, 1, t)) + 0.008 * smooth(0.84, 0.97, t),
        { cap: 0.35, segs: 44 },
      ),
      col,
    );
    b.add(
      down(A + 0.055, A + 0.008, () => 0.072, { cap: 0.2, segs: 12 }),
      dark,
      { weights: 1 },
    );
  } else {
    if (a.bottom === 'shorts') {
      b.add(
        down(0.07, K + 0.075, (t) => mix(0.096, 0.1, t), { cap: 0.2 }),
        col,
        { weights: 0 },
      );
      b.add(
        down(K + 0.11, K + 0.066, () => 0.102, { cap: 0.12, segs: 10 }),
        dark,
        { weights: 0 },
      );
    }
    b.add(
      down(
        0.03,
        A - 0.01,
        (t) =>
          mix(mix(0.076, 0.06, smooth(0.1, 0.5, t)), 0.046, smooth(0.62, 1, t)) +
          0.006 * Math.exp(-(((t - 0.68) / 0.12) ** 2)),
        { segs: 44 },
      ),
      a.skin,
    );
    b.add(
      down(A + 0.11, A - 0.02, () => 0.053, { cap: 0.25, segs: 16 }),
      '#fafafa',
      { weights: 1 },
    );
    b.add(
      down(A + 0.118, A + 0.092, () => 0.056, { cap: 0.12, segs: 10 }),
      a.shoeColor === '#f4f4f0' ? '#d5d8dd' : a.shoeColor,
      { weights: 1 },
    );
  }
  // 运动鞋：鞋底、鞋身、鞋口、鞋带
  const y0 = A - ANKLE,
    shoe = a.shoeColor,
    light = new THREE.Color(shoe).getHSL({}).l > 0.8,
    foot = { weights: 2 };
  const slab = (from, to, w, l0, l1, c, dome = 0) =>
    b.add(
      surface(
        40,
        14,
        (u, v) => {
          const q = u * Math.PI * 2,
            e = v <= 0 || v >= 1 ? 0 : Math.sin(Math.PI * v) ** 0.35,
            c0 = Math.cos(q),
            s0 = Math.sin(q);
          const z = (c0 > 0 ? l1 : l0) * Math.abs(c0) ** 0.8 * Math.sign(c0) * e;
          return [
            Math.sign(s0) * Math.abs(s0) ** 0.8 * w * e * (1 + 0.1 * smooth(0, l1, z)),
            y0 + mix(from, to, v) - dome * Math.max(0, z / l1) * v,
            z,
          ];
        },
        { wrapU: true, ref: [0, y0 + (from + to) / 2, 0.03] },
      ),
      c,
      foot,
    );
  slab(0, 0.042, 0.08, 0.108, 0.198, light ? '#cfd4da' : '#fbfbfb');
  slab(0.024, 0.142, 0.075, 0.1, 0.187, shoe, 0.048);
  b.add(
    down(y0 + 0.155, y0 + 0.1, () => 0.07, { cap: 0.25, segs: 12 }),
    shade(shoe, -0.07),
    foot,
  );
  for (const i of [0, 1, 2]) {
    const z = 0.068 + i * 0.03,
      y = y0 + 0.134 - i * 0.014;
    b.add(
      tube(
        [
          [-0.036, y - 0.01, z],
          [0, y + 0.004, z + 0.002],
          [0.036, y - 0.01, z],
        ],
        () => [0.007, 0.0055],
        { segs: 10, sides: 8 },
      ),
      light ? '#9aa3af' : '#ffffff',
      foot,
    );
  }
  b.build(bones[0], mats, bones);
}
