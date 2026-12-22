// 头部：脸、眼睛（会眨）、眉毛、嘴、耳朵、发型、帽子、眼镜。坐标原点在头的中心，脸朝 +z。
import * as THREE from 'three';
import { Builder, surface, ball, tube, smooth, mix } from './shapes.js';

export const HEAD = { w: 0.305, h: 0.33, d: 0.29 };
const N = 2.3;
const EYE = { x: 0.118, y: -0.004, r: 0.09 };

/** 高度 t（-1 下巴 ~ 1 头顶）处的粗细：脸颊饱满，下巴略收 */
const girth = (t) =>
  (1 - Math.min(1, Math.abs(t)) ** N) ** (1 / N) * (1 - 0.085 * smooth(-0.2, -1, t)) +
  0.03 * Math.exp(-(((t + 0.42) / 0.3) ** 2));
/** 头表面的点。a：0 = 正前方，转向 +x；p：0 = 头顶，π = 下巴；lift 是离表面的距离 */
export function headPoint(a, p, lift = 0) {
  const c = Math.cos(p),
    t = Math.sign(c) * Math.abs(c) ** (2 / N),
    g = girth(t);
  const x = Math.sin(a) * g * HEAD.w,
    y = t * HEAD.h,
    z = Math.cos(a) * g * HEAD.d;
  const nx = x / HEAD.w ** 2,
    ny = y / HEAD.h ** 2,
    nz = z / HEAD.d ** 2,
    l = Math.hypot(nx, ny, nz) || 1;
  return [x + (nx / l) * lift, y + (ny / l) * lift, z + (nz / l) * lift];
}
/** 脸正面 (x, y) 处的 z */
export function faceZ(x, y) {
  const g = girth(y / HEAD.h);
  return g * HEAD.d * Math.sqrt(Math.max(0, 1 - (x / (g * HEAD.w)) ** 2));
}
const outward = (p) => [p.x / HEAD.w ** 2, p.y / HEAD.h ** 2, p.z / HEAD.d ** 2];
const onFace = (x, y, lift = 0) => [x, y, faceZ(x, y) + lift];
const shade = (hex, l, s = 0) => new THREE.Color(hex).offsetHSL(0, s, l);
const luma = (hex) => {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
};
const rad = (d) => (d * Math.PI) / 180;

/** 贴在脸上的一片：上下边缘是 x 的函数 */
const patch = (w, lower, upper, lift, x0 = 0) =>
  surface(
    24,
    8,
    (u, v) => {
      const x = mix(-w, w, u),
        y = mix(lower(x / w), upper(x / w), v);
      return onFace(x0 + x, y, lift * Math.min(1, 6 * Math.min(u, 1 - u) + 0.2));
    },
    { ref: [0, 0, 0] },
  );

function face(b, a) {
  const skin = new THREE.Color(a.skin),
    pink = skin.clone().lerp(new THREE.Color('#ff5a4e'), 0.38),
    warm = skin.clone().lerp(new THREE.Color('#e0603e'), 0.13);
  const c = new THREE.Color();
  b.add(
    surface(64, 44, (u, v) => headPoint(u * Math.PI * 2, v * Math.PI), { wrapU: true }),
    (x, y, z) => {
      c.copy(skin);
      if (a.blush && z > 0)
        c.lerp(pink, 0.75 * Math.exp(-(((Math.abs(x) - 0.175) / 0.052) ** 2) - ((y + 0.105) / 0.04) ** 2));
      return c;
    },
  );
  // 鼻子、耳朵
  b.add(ball(onFace(0, -0.068, 0.004), [0.034, 0.026, 0.03]), warm);
  for (const s of [-1, 1]) {
    b.add(ball([s * 0.302, -0.025, -0.01], [0.034, 0.066, 0.046], { rot: [0, s * 0.35, s * -0.12] }), skin);
    b.add(ball([s * 0.318, -0.025, 0.008], [0.022, 0.042, 0.028], { rot: [0, s * 0.35, s * -0.12] }), warm);
  }
  // 眉毛
  const thick = { soft: 0.0125, thick: 0.019, thin: 0.008 }[a.brows];
  const brow = luma(a.hairColor) > 0.5 ? shade(a.hairColor, -0.22) : shade(a.hairColor, -0.02);
  for (const s of [-1, 1]) {
    const up = a.mouth === 'smirk' && s > 0 ? 0.02 : 0;
    b.add(
      tube(
        [
          [0.062, 0.106],
          [0.115, 0.127],
          [0.178, 0.1],
        ].map(([x, y]) => onFace(s * x, y + up, 0.006)),
        (t) => [thick * mix(1.1, 0.7, t), 0.009],
        { out: outward, segs: 14, sides: 10 },
      ),
      brow,
    );
  }
  // 嘴
  const lip = skin.clone().lerp(new THREE.Color('#8c2f2a'), 0.62);
  if (a.mouth === 'grin') {
    const top = (k) => -0.132 + 0.012 * k * k,
      bottom = (k) => top(k) - 0.082 * Math.sqrt(Math.max(0, 1 - k * k)) ** 1.2;
    b.add(patch(0.092, bottom, top, 0.004), '#6b1f24');
    b.add(
      patch(
        0.082,
        (k) => mix(top(k), bottom(k), 0.36),
        (k) => top(k) - 0.003,
        0.0075,
      ),
      '#ffffff',
    );
    b.add(
      patch(
        0.05,
        (k) => mix(top(0.5), bottom(0.5), 0.97) - 0.004 * (1 - k * k),
        (k) => mix(top(0.5), bottom(0.5), 0.97) + 0.024 * Math.sqrt(1 - k * k),
        0.0075,
      ),
      '#f0787c',
    );
  } else {
    const pts =
      a.mouth === 'smirk'
        ? [
            [-0.05, -0.158],
            [0.0, -0.168],
            [0.045, -0.158],
            [0.078, -0.128],
          ]
        : [
            [-0.078, -0.138],
            [-0.042, -0.162],
            [0, -0.17],
            [0.042, -0.162],
            [0.078, -0.138],
          ];
    b.add(
      tube(
        pts.map(([x, y]) => onFace(x, y, 0.002)),
        () => [0.0085, 0.007],
        { out: outward, segs: 20, sides: 10 },
      ),
      lip,
    );
  }
}

/** 眼球（虹膜、瞳孔、高光按角度上色）和会动的眼皮。返回眼皮关节 */
function eyes(root, a, materials) {
  const iris = new THREE.Color(a.eyeColor),
    rim = shade(a.eyeColor, -0.12),
    white = new THREE.Color('#ffffff'),
    black = new THREE.Color('#0d0a0a');
  const lidSkin = new THREE.Color(a.skin).lerp(new THREE.Color('#b0523a'), 0.16);
  const lids = [];
  for (const s of [-1, 1]) {
    const cx = s * EYE.x,
      cz = faceZ(cx, EYE.y) - EYE.r + 0.031;
    // 瞳孔朝前，稍微向内，角度分界处放两圈顶点，边缘清楚
    const stops = [0, 0.13, 0.2, 0.255, 0.265, 0.36, 0.44, 0.495, 0.505, 0.555, 0.565, 0.8, 1.2, 1.7];
    const g = surface(
      40,
      stops.length - 1,
      (u, v) => {
        const p = stops[Math.round(v * (stops.length - 1))],
          q = u * Math.PI * 2;
        return [EYE.r * Math.sin(p) * Math.cos(q), EYE.r * Math.sin(p) * Math.sin(q), EYE.r * Math.cos(p)];
      },
      { wrapU: true },
    );
    const c = new THREE.Color();
    const col = (x, y, z) => {
      const p = Math.acos(Math.min(1, z / EYE.r));
      if (p < 0.26) return black;
      if (p < 0.5)
        return c
          .copy(iris)
          .lerp(rim, smooth(-0.02, 0.04, y))
          .offsetHSL(0, 0, 0.07 * smooth(0.01, -0.03, y));
      if (p < 0.56) return rim;
      return white;
    };
    const eye = new Builder();
    eye.add(g, col, { gloss: true });
    eye.add(ball([0.017, 0.022, EYE.r - 0.007], [0.0115, 0.0115, 0.004], { seg: 14 }), '#ffffff', { gloss: true });
    const eg = new THREE.Group();
    eg.position.set(cx, EYE.y, cz);
    eg.rotation.y = s * 0.02;
    root.add(eye.build(eg, materials));
    // 眼皮：比眼球大一点的半球，前缘停在瞳孔上方；转下来就是闭眼
    const lid = new Builder(),
      r = EYE.r + 0.004;
    lid.add(
      surface(28, 12, (u, v) => {
        const q = u * Math.PI,
          p = v * Math.PI; // 前半球的上半
        return [r * Math.cos(q) * Math.sin(p), r * Math.sin(q) * Math.sin(p), r * Math.cos(p)];
      }),
      lidSkin,
    );
    const edge = Array.from({ length: 9 }, (_, i) => {
      const q = mix(-1.0, 1.0, i / 8);
      return [r * Math.sin(q), 0.001, r * Math.cos(q)];
    });
    lid.add(
      tube(edge, (t) => (a.lashes ? 0.0062 : 0.0038) * (0.55 + 0.45 * Math.sin(Math.PI * t)), { segs: 20, sides: 8 }),
      '#1c1414',
    );
    if (a.lashes)
      for (const k of [0.62, 0.8, 0.98]) {
        const q = s * k,
          dir = [Math.sin(q), 0, Math.cos(q)];
        lid.add(
          tube(
            [
              [r * dir[0], 0.002, r * dir[2]],
              [(r + 0.011) * dir[0] + s * 0.004, 0.008, (r + 0.011) * dir[2]],
              [(r + 0.02) * dir[0] + s * 0.01, 0.02, (r + 0.016) * dir[2]],
            ],
            (t) => mix(0.0042, 0.0018, t),
            { segs: 8, sides: 6 },
          ),
          '#1c1414',
        );
      }
    const lg = new THREE.Group();
    lg.position.copy(eg.position);
    root.add(lid.build(lg, materials));
    lids.push(lg);
  }
  return lids;
}

/** 头皮外壳：line(a) 是发际线高度（0 头顶 ~ π 下巴的角度），厚 lift，边缘收圆，带一点发束的起伏 */
function shell(line, lift, { groove = 0, strands = 26, twist = 0, top = 0, brim = lift, nu = 104 } = {}) {
  return surface(
    nu,
    26,
    (u, v) => {
      const a = (u - 0.5) * Math.PI * 2,
        end = line(a),
        w = v ** 0.9;
      const p = Math.max(1e-3, w * end);
      const edge = v > 0.82 ? Math.sqrt(Math.max(0, 1 - ((v - 0.82) / 0.18) ** 2)) : 1;
      const wave = 1 - groove * (0.5 + 0.5 * Math.cos(strands * a + twist * p)) * smooth(0.05, 0.5, v);
      return headPoint(
        a,
        p,
        (mix(lift, brim, smooth(0.35, 0.95, v)) + top * Math.max(0, Math.cos(p))) * wave * edge - 0.012 * (1 - edge),
      );
    },
    { wrapU: true, ref: [0, 0, 0] },
  );
}
/** 发际线：front/temple/side/back 是各方向的角度（度），平滑过渡 */
const hairline = (front, temple, side, back) => {
  const keys = [
    [0, front],
    [42, temple],
    [84, side],
    [122, mix(side, back, 0.72)],
    [180, back],
  ];
  return (a) => {
    const d = Math.abs((a * 180) / Math.PI);
    let i = 0;
    while (i < keys.length - 2 && d > keys[i + 1][0]) i++;
    return rad(mix(keys[i][1], keys[i + 1][1], smooth(keys[i][0], keys[i + 1][0], d)));
  };
};
/** 贴着头走的一缕头发：pts = [水平角, 竖直角, 离头距离] */
const lock = (pts, w, h, opt = {}) =>
  tube(
    pts.map(([a, p, l]) => headPoint(rad(a), rad(p), l)),
    (t) => [w * mix(1, opt.tip ?? 0.2, t ** 1.8), h * mix(1, 0.6, t)],
    { out: outward, segs: 18, sides: 12, cap: 0.7 },
  );
/** 自由摆放的一缕（垂下来的长发） */
const strand = (pts, w, h, tip = 0.5) =>
  tube(pts, (t) => [w * mix(1, tip, t ** 2), h * mix(1, 0.7, t)], {
    out: (p) => [p.x, 0.0001, p.z + 0.02],
    segs: 22,
    sides: 12,
    cap: 0.7,
  });

function hair(b, a) {
  const base = new THREE.Color(a.hairColor),
    dark = shade(a.hairColor, luma(a.hairColor) < 0.06 ? -0.014 : -0.035),
    light = shade(a.hairColor, luma(a.hairColor) < 0.06 ? 0.014 : 0.035);
  const tone = (i) => [base, light, dark][((i % 3) + 3) % 3];
  const covered = a.hat === 'cap' || a.hat === 'beanie';
  const lift = (v) => (covered ? Math.min(v, 0.006) : v);
  const add = (g, c = base) => b.add(g, c);

  if (a.hair === 'crop') {
    add(shell(hairline(50, 55, 78, 122), lift(0.017), { top: covered ? 0 : 0.01 }), dark);
    return;
  }
  if (a.hair === 'short') {
    add(
      shell(hairline(48, 58, 84, 124), lift(0.034), { groove: 0.22, strands: 22, twist: 2, top: covered ? 0 : 0.03 }),
    );
    if (!covered) {
      // 从左边分缝往右扫的刘海
      [
        [-38, 58, 0],
        [-24, 63, 1],
        [-6, 64, 2],
        [12, 62, 0],
        [30, 60, 1],
        [47, 63, 2],
      ].forEach(([to, drop, i]) =>
        add(
          lock(
            [
              [-28 + to * 0.15, 20, 0.045],
              [-26 + to * 0.55, 38, 0.062],
              [to, drop, 0.024],
            ],
            0.056,
            0.03,
          ),
          tone(i),
        ),
      );
      add(
        lock(
          [
            [-34, 18, 0.05],
            [-58, 42, 0.05],
            [-68, 70, 0.02],
          ],
          0.05,
          0.026,
        ),
        tone(1),
      );
      add(
        lock(
          [
            [60, 22, 0.05],
            [66, 48, 0.048],
            [70, 74, 0.018],
          ],
          0.05,
          0.026,
        ),
        tone(2),
      );
    } else
      for (const s of [-1, 1])
        add(
          lock(
            [
              [s * 58, 56, 0.012],
              [s * 64, 74, 0.016],
              [s * 68, 90, 0.008],
            ],
            0.03,
            0.016,
          ),
          tone(1),
        );
    return;
  }
  if (a.hair === 'part') {
    add(shell(hairline(46, 62, 88, 126), lift(0.036), { groove: 0.2, strands: 24, top: covered ? 0 : 0.026 }));
    for (const s of [-1, 1]) {
      if (!covered)
        [
          [16, 66, 0],
          [32, 74, 1],
          [47, 82, 2],
        ].forEach(([to, drop, i]) =>
          add(
            lock(
              [
                [s * 5, 20, 0.044],
                [s * (4 + to * 0.35), 38, 0.066],
                [s * to * 0.95, 56, 0.05],
                [s * (to + 9), drop, 0.02],
              ],
              0.052,
              0.028,
            ),
            tone(i + (s > 0)),
          ),
        );
      add(
        lock(
          [[s * 60, 30, 0.04].map((v, k) => (k === 2 ? lift(v) : v)), [s * 66, 58, lift(0.05)], [s * 70, 92, 0.016]],
          0.05,
          0.024,
        ),
        tone(1),
      );
    }
    return;
  }
  if (a.hair === 'curly') {
    const line = hairline(50, 60, 90, 128);
    add(shell(line, lift(0.03)), dark);
    const count = 120;
    for (let i = 0; i < count; i++) {
      const p = Math.acos(1 - (2 * (i + 0.5)) / count),
        q = ((i * 2.399963) % (Math.PI * 2)) - Math.PI;
      if (p > line(q) - 0.02 || (covered && p < rad(72))) continue;
      const r = 0.05 + 0.014 * Math.sin(i * 12.9);
      add(
        ball(headPoint(q, p, covered ? 0.014 : 0.042 + 0.012 * Math.cos(i * 7.7)), [r, r * 0.95, r], { seg: 12 }),
        tone(i),
      );
    }
    return;
  }
  // 以下是长一些的发型
  const bangs = () => {
    if (covered) return;
    [
      [-46, 80, 2],
      [-30, 73, 0],
      [-13, 72, 1],
      [4, 73, 0],
      [21, 72, 2],
      [37, 75, 1],
      [51, 82, 0],
    ].forEach(([to, drop, i]) =>
      add(
        lock(
          [
            [to * 0.25, 14, 0.036],
            [to * 0.75, 42, 0.05],
            [to, drop, 0.02],
          ],
          0.05,
          0.024,
          { tip: 0.34 },
        ),
        tone(i),
      ),
    );
  };
  const swept = () => {
    if (covered) return;
    for (const s of [-1, 1])
      [
        [14, 56, 0],
        [32, 62, 1],
        [50, 70, 2],
      ].forEach(([to, drop, i]) =>
        add(
          lock(
            [
              [s * 4 - 6, 22, 0.034],
              [s * to * 0.6 - 4, 44, 0.044],
              [s * (to + 16), drop, 0.022],
              [s * (to + 34), drop + 12, 0.012],
            ],
            0.046,
            0.022,
          ),
          tone(i),
        ),
      );
  };
  if (a.hair === 'bob') {
    add(shell(hairline(50, 66, 96, 134), lift(0.036), { groove: 0.18, strands: 26, top: covered ? 0 : 0.022 }));
    bangs();
    for (let i = 0; i <= 14; i++) {
      const d = mix(58, 302, i / 14),
        q = rad(d),
        side = Math.min(1, Math.abs(d - 180) / 122),
        l = lift(0.035);
      const end = [Math.sin(q) * 0.325, -0.24 - 0.02 * (1 - side), Math.cos(q) * 0.3 - 0.005];
      add(
        strand(
          [
            headPoint(q, rad(covered ? 64 : 44), l),
            headPoint(q, rad(78), l + 0.014),
            [Math.sin(q) * 0.352, -0.12, Math.cos(q) * 0.335],
            end,
            [end[0] * 0.84, end[1] - 0.045, end[2] * 0.84],
          ],
          0.056,
          0.032,
          0.8,
        ),
        tone(i),
      );
    }
    return;
  }
  if (a.hair === 'long') {
    add(shell(hairline(50, 66, 96, 134), lift(0.036), { groove: 0.18, strands: 26, top: covered ? 0 : 0.022 }));
    swept();
    for (let i = 0; i <= 14; i++) {
      const d = mix(62, 298, i / 14),
        q = rad(d),
        front = Math.abs(d - 180) / 118,
        l = lift(0.035),
        y = -0.62 + 0.1 * front + 0.02 * Math.sin(i * 2.1);
      const sx = Math.sin(q),
        sz = Math.cos(q);
      add(
        strand(
          [
            headPoint(q, rad(covered ? 64 : 44), l),
            headPoint(q, rad(80), l + 0.012),
            [sx * 0.34, -0.17, sz * 0.32 - 0.01],
            [sx * 0.3, -0.36, sz * 0.2 - 0.09 + 0.05 * front],
            [sx * 0.26, y, sz * 0.12 - 0.13 + 0.12 * front],
          ],
          0.06,
          0.034,
          0.55,
        ),
        tone(i),
      );
    }
    return;
  }
  // 马尾、丸子头：全部往后梳
  add(shell(hairline(50, 60, 84, 122), lift(0.026), { groove: 0.28, strands: 34, top: covered ? 0 : 0.012 }));
  swept();
  for (const s of [-1, 1])
    add(
      lock(
        [
          [s * 62, 62, 0.014],
          [s * 66, 80, 0.018],
          [s * 64, 102, 0.012],
        ],
        0.02,
        0.012,
      ),
      tone(1),
    );
  if (a.hair === 'ponytail') {
    const y = covered ? -0.02 : 0.15,
      z = covered ? -0.3 : -0.285;
    b.add(
      tube(
        Array.from({ length: 13 }, (_, i) => {
          const q = (i / 12) * Math.PI * 2;
          return [Math.cos(q) * 0.046, y + Math.sin(q) * 0.046, z - 0.028];
        }),
        () => 0.018,
        { segs: 30, sides: 8, cap: 0.01 },
      ),
      a.topColor,
    );
    [
      [-0.045, 0],
      [0.045, 1],
      [0, 2],
      [-0.022, 1],
      [0.024, 0],
    ].forEach(([x, i], k) =>
      add(
        tube(
          [
            [x * 0.3, y - 0.004, z + 0.02],
            [x * 0.5, y + 0.012, z - 0.045],
            [x * 1.3, y - 0.05, z - 0.115],
            [x * 1.7, y - 0.2, z - 0.135],
            [x * 1.4, y - 0.36, z - 0.1],
            [x * 0.7, y - 0.49 + 0.025 * k, z - 0.04],
          ],
          (t) => {
            const w = 0.026 + 0.036 * smooth(0.06, 0.4, t) - 0.044 * smooth(0.55, 1, t);
            return [w * 1.05, w];
          },
          { segs: 24, sides: 12, cap: 0.7 },
        ),
        tone(i),
      ),
    );
  } else {
    const c = covered ? [0, -0.1, -0.35] : [0, 0.33, -0.14];
    add(ball(c, [0.115, 0.1, 0.11], { seg: 28 }));
    for (let i = 0; i < 6; i++) {
      const q0 = (i / 6) * Math.PI * 2;
      add(
        tube(
          Array.from({ length: 7 }, (_, k) => {
            const t = k / 6,
              q = q0 + t * 2.2,
              h = mix(-0.075, 0.085, t),
              r = 0.112 * Math.sqrt(Math.max(0.08, 1 - (h / 0.11) ** 2));
            return [c[0] + Math.cos(q) * r, c[1] + h, c[2] + Math.sin(q) * r];
          }),
          () => [0.036, 0.018],
          { out: (p) => [p.x - c[0], p.y - c[1], p.z - c[2]], segs: 16, sides: 10, cap: 0.7 },
        ),
        tone(i),
      );
    }
  }
}

function hat(b, a) {
  const col = a.hatColor,
    dark = shade(col, -0.06);
  if (a.hat === 'cap') {
    b.add(shell(hairline(64, 66, 76, 90), 0.05, { top: 0.03, brim: 0.026 }), col);
    b.add(ball(headPoint(0, 0.001, 0.083), [0.02, 0.012, 0.02], { seg: 14 }), dark);
    // 帽檐：前面一片弧形，中间高、两边低
    b.add(
      surface(
        30,
        16,
        (u, v) => {
          const s = mix(-1, 1, u),
            th = v * Math.PI * 2,
            k = 0.5 - 0.5 * Math.cos(th),
            a0 = s * rad(66);
          const [x, y, z] = headPoint(a0, rad(61), 0.012);
          const len = 0.25 * Math.sqrt(Math.max(0, 1 - s * s)) * k;
          return [x * (1 + len * 0.25), y - 0.03 * s * s - len * 0.16 + 0.011 * Math.sin(th), z + len];
        },
        { ref: [0, 0.1, 0.3] },
      ),
      dark,
    );
  } else if (a.hat === 'beanie') {
    b.add(shell(hairline(58, 60, 72, 86), 0.055, { top: 0.055, groove: 0.1, strands: 40 }), col);
    const line = hairline(58, 60, 72, 86);
    b.add(
      surface(
        80,
        14,
        (u, v) => {
          const q = u * Math.PI * 2,
            t = v * Math.PI * 2,
            d = q > Math.PI ? q - Math.PI * 2 : q;
          const rib = 1 - 0.1 * (0.5 + 0.5 * Math.cos(40 * d));
          return headPoint(d, line(d) - 0.05 + 0.115 * Math.cos(t), 0.042 + 0.034 * Math.sin(t) * rib);
        },
        { wrapU: true, ref: [0, 0, 0] },
      ),
      dark,
    );
    const top = headPoint(0, 0.001, 0.145);
    for (let i = 0; i < 26; i++) {
      const p = Math.acos(1 - (2 * (i + 0.5)) / 26),
        q = i * 2.4;
      b.add(
        ball(
          [
            top[0] + 0.045 * Math.sin(p) * Math.cos(q),
            top[1] + 0.045 * Math.cos(p),
            top[2] + 0.045 * Math.sin(p) * Math.sin(q),
          ],
          [0.028, 0.028, 0.028],
          { seg: 10 },
        ),
        i % 2 ? col : dark,
      );
    }
  } else if (a.hat === 'headphones') {
    const big = a.hair === 'curly' ? 0.075 : 0.055;
    b.add(
      tube(
        Array.from({ length: 13 }, (_, i) => {
          const q = mix(-1.65, 1.65, i / 12);
          return [Math.sin(q) * (HEAD.w + big), Math.cos(q) * (HEAD.h + big + 0.012), 0];
        }),
        () => [0.026, 0.013],
        { out: (p) => [p.x, p.y, 0], segs: 40, sides: 10 },
      ),
      dark,
    );
    for (const s of [-1, 1]) {
      b.add(ball([s * (HEAD.w + 0.035), -0.025, 0], [0.036, 0.088, 0.08]), '#2c2d33');
      b.add(ball([s * (HEAD.w + 0.058), -0.025, 0], [0.032, 0.074, 0.067]), col);
    }
  }
}

function glasses(b, a) {
  if (a.glasses === 'none') return;
  const sun = a.glasses === 'sun',
    n = a.glasses === 'round' ? 2 : sun ? 2.8 : 4,
    rx = sun ? 0.1 : 0.097,
    ry = a.glasses === 'round' ? 0.095 : 0.08;
  const col = sun ? '#16161a' : a.glasses === 'round' ? '#33302e' : '#5a3524';
  const pw = (v) => Math.sign(v) * Math.abs(v) ** (2 / n);
  const z = (x) => 0.336 - 0.55 * x * x,
    cy = EYE.y - 0.002;
  for (const s of [-1, 1]) {
    const cx = s * 0.118,
      ring = (k) => (u) => {
        const q = u * Math.PI * 2,
          x = cx + pw(Math.cos(q)) * rx * k;
        return [x, cy + pw(Math.sin(q)) * ry * k, z(x)];
      };
    const r = ring(1);
    b.add(
      surface(
        48,
        10,
        (u, v) => {
          const p = r(u),
            t = v * Math.PI * 2,
            d = Math.hypot(p[0] - cx, p[1] - cy),
            k = 0.0085 * Math.cos(t);
          return [p[0] + ((p[0] - cx) / d) * k, p[1] + ((p[1] - cy) / d) * k, p[2] + 0.0085 * Math.sin(t)];
        },
        { wrapU: true, ref: [cx, cy, z(cx)] },
      ),
      col,
      { gloss: true },
    );
    if (sun)
      b.add(
        surface(
          40,
          8,
          (u, v) => {
            const p = ring(Math.max(0.001, v))(u);
            p[2] = z(p[0]) + 0.008 * (1 - v * v);
            return p;
          },
          { wrapU: true, ref: [cx, cy, 0] },
        ),
        '#22242c',
        { gloss: true },
      );
    b.add(
      tube(
        [
          [s * 0.212, 0.012, z(0.212)],
          [s * 0.29, 0.015, 0.2],
          [s * 0.322, 0.012, 0.02],
          [s * 0.315, -0.01, -0.05],
        ],
        () => 0.0085,
        { segs: 18, sides: 8 },
      ),
      col,
      { gloss: true },
    );
  }
  b.add(
    tube(
      [
        [-0.026, 0.008, z(0.026)],
        [0, 0.018, z(0) + 0.003],
        [0.026, 0.008, z(0.026)],
      ],
      () => 0.008,
      { segs: 10, sides: 8 },
    ),
    col,
    { gloss: true },
  );
}

/** 整个头，返回会动的眼皮 */
export function buildHead(root, a, materials) {
  const b = new Builder();
  face(b, a);
  hair(b, a);
  hat(b, a);
  glasses(b, a);
  b.build(root, materials);
  return eyes(root, a, materials);
}
