// 演出时间表：第几秒、在哪里、放哪种烟花，什么时候出字幕，配什么音符。纯函数，不碰画面和声音。
// 每台设备按同一张表照着演，所以这里不能用 Math.random()：同一条链接在谁那里算出来都一样。
// 坐标以大礼堂为原点：x 向东、y 向上、z 向南（观众在南边的草坪上），单位米。
import { mulberry32 } from '../engine/rng.js';

const BEAT = 0.625, // 一拍多少秒
  BAR = BEAT * 4;
const OPENING_BARS = 10,
  FINALE_BARS = 9;
const SONG_BEAT = 0.6;
/** 夜空里的字亮多少秒 */
export const WORD_LIFE = 5.8;
/** 会照亮地面的烟花至少隔多久。大面积的闪光每秒不能超过 3 次，对光敏感的人会不舒服（WCAG 2.3.1） */
export const FLASH_GAP = 0.42;

/** 每种烟花：n 火星数，life 亮多少秒，drag 炸开后多快停住，gravity 往下坠，gain 亮度，tail 拖尾多少秒，sparkle 熄灭前闪不闪 */
export const KINDS = {
  peony: { n: 230, life: 2.7, drag: 2.3, gravity: 5, gain: 1, tail: 0.34, sparkle: 0 },
  crackle: { n: 230, life: 3, drag: 2.5, gravity: 4.4, gain: 1, tail: 0.22, sparkle: 1 },
  ring: { n: 110, life: 2.5, drag: 2.1, gravity: 4.4, gain: 1.15, tail: 0.3, sparkle: 0 },
  willow: { n: 170, life: 5, drag: 1.5, gravity: 2.9, gain: 0.8, tail: 0.95, sparkle: 0.5 },
  word: { life: WORD_LIFE, drag: 5, gravity: 0.12, gain: 0.5, tail: 0.12, sparkle: 0.35 },
};

const COLORS = [
  ['#ff5a4d', '#ffd27a'],
  ['#ffd27a', '#fff3d0'],
  ['#8a5bff', '#ff7ad9'],
  ['#39c6ff', '#d5f5ff'],
  ['#5dffa8', '#f6ffd0'],
  ['#ff7ad9', '#ffffff'],
];
const GOLD = ['#ffb84d', '#ffe2a0'];

// ---- 音符：MIDI 编号，60 是中央 C ----
const CHORDS = {
  C: [48, 60, 64, 67, 72],
  G: [43, 59, 62, 67, 71],
  Am: [45, 60, 64, 69, 72],
  F: [41, 60, 65, 69, 72],
};
const LOOP = ['C', 'G', 'Am', 'F'];
/** 生日歌（1893 年的旋律，早已没有版权）：[音高, 几拍]，四句，每句从弱拍开始 */
// prettier-ignore
const SONG = [
  [67, 0.75], [67, 0.25], [69, 1], [67, 1], [72, 1], [71, 2],
  [67, 0.75], [67, 0.25], [69, 1], [67, 1], [74, 1], [72, 2],
  [67, 0.75], [67, 0.25], [79, 1], [76, 1], [72, 1], [71, 1], [69, 1],
  [77, 0.75], [77, 0.25], [76, 1], [72, 1], [74, 1], [72, 3],
];
/** 每小节三拍，第一小节从第 1 拍开始（第 0 拍是弱起） */
const SONG_CHORDS = ['C', 'G', 'G', 'C', 'C', 'F', 'C', 'C'];

/** 一句字幕停多久：按字数算，够慢慢读完 */
export const readingTime = (text) => Math.min(14, Math.max(3.6, 2.4 + [...text].length * 0.2));

/**
 * @param {import('./link.js').Show} show
 * @returns {{duration:number, bursts:object[], subtitles:Array<{t:number, until:number, text:string}>, notes:object[], shots:object[]}}
 *   时间都从开场算起，单位秒
 */
export function buildTimeline({ sky, lines, song }) {
  const rng = mulberry32(20);
  const bursts = [],
    notes = [],
    subtitles = [];
  let colorAt = 0;
  const between = (a, b) => a + (b - a) * rng();

  /** 放一发：side 是左右位置，-1 最左、1 最右 */
  function fire(t, side, { kind = 'peony', y = between(110, 175), size = between(50, 70), colors, z } = {}) {
    const [color, color2] = colors ?? (kind === 'willow' ? GOLD : COLORS[colorAt++ % COLORS.length]);
    bursts.push({ t, x: side * 150, y, z: z ?? between(-110, -60), kind, size, color, color2 });
  }
  const word = (t, text, colors = GOLD) =>
    bursts.push({ t, x: 0, y: 88, z: -70, kind: 'word', size: 0, text, color: colors[0], color2: colors[1] });
  const note = (t, midi, len, gain, voice) => notes.push({ t, midi, len, gain, voice });

  /** 一小节伴奏：level 0 只有铺底，1 加分解和弦，2 加低音，3 加鼓 */
  function accompany(t, chord, level, bar = BAR) {
    const [root, ...tones] = CHORDS[chord];
    for (const m of tones.slice(0, 3)) note(t, m, bar * 1.05, 0.5, 'pad');
    if (level >= 1)
      [0, 1, 2, 3, 2, 1, 2, 1].forEach((i, k) =>
        note(t + (k * bar) / 8, tones[i] + 12, 0.5, k % 4 ? 0.34 : 0.5, 'pluck'),
      );
    if (level >= 2) for (const k of [0, 3, 4]) note(t + (k * bar) / 8, root, 0.55, 0.7, 'bass');
    if (level >= 3) for (let k = 0; k < 4; k++) note(t + (k * bar) / 4, 36, 0.2, k % 2 ? 0.55 : 0.8, 'kick');
  }

  // ---- 第一幕：开场，由疏到密 ----
  for (let b = 0; b < OPENING_BARS; b++) accompany(b * BAR, LOOP[b % 4], b < 1 ? 0 : b < 3 ? 1 : b < 6 ? 2 : 3);
  fire(0, 0, { y: 165, size: 62, colors: GOLD });
  for (let b = 1; b < 4; b++) {
    const s = b % 2 ? 1 : -1;
    fire(b * BAR, s * between(0.35, 0.7));
    fire(b * BAR + BEAT * 2, -s * between(0.3, 0.75), { kind: b === 2 ? 'ring' : 'peony' });
  }
  for (let b = 4; b < 8; b++) {
    const s = b % 2 ? 1 : -1;
    fire(b * BAR, s * between(0.5, 0.9), { kind: b % 2 ? 'crackle' : 'peony' });
    fire(b * BAR + BEAT * 1.5, -s * between(0.1, 0.4), { kind: 'ring', y: between(140, 185) });
    fire(b * BAR + BEAT * 3, -s * between(0.55, 0.95));
  }
  for (const side of [-1, -0.5, 0, 0.5, 1])
    fire(8 * BAR + Math.abs(side) * 0.5, side, { kind: 'crackle', y: 168 - Math.abs(side) * 45, size: 56 });
  for (const side of [-0.7, 0, 0.7]) fire(9 * BAR, side, { kind: 'willow', y: 172 - Math.abs(side) * 30, size: 74 });

  // ---- 第二幕：夜空里的字 ----
  const act2 = OPENING_BARS * BAR + 1.5,
    beat = (n) => act2 + n * SONG_BEAT;
  if (song) {
    let at = 0;
    for (const [midi, len] of SONG) {
      note(beat(at), midi + 12, len * SONG_BEAT + 0.5, 0.95, 'bell');
      at += len;
    }
    SONG_CHORDS.forEach((chord, i) => {
      const [root, a, b, c] = CHORDS[chord],
        t = beat(1 + i * 3);
      for (const m of [a, b, c]) note(t, m, SONG_BEAT * 3, 0.32, 'pad');
      note(t, root, 0.7, 0.55, 'bass');
      for (const k of [1, 2]) for (const m of [b, c]) note(t + k * SONG_BEAT, m, 0.35, 0.24, 'pluck');
    });
  } else for (let b = 0; b < 6; b++) accompany(act2 + b * BAR, LOOP[b % 4], 2);
  const words = sky.length ? [sky[0], sky[1] ?? sky[0]] : [];
  words.forEach((text, i) => word(beat(1 + i * 12), text, i ? COLORS[3] : GOLD));
  for (const p of [0, 1, 2, 3]) {
    const quiet = words.length && p % 2 === 0; // 字刚亮起来，旁边只放矮的
    for (const s of [-1, 1])
      fire(beat(4 + p * 6) + (s > 0 ? 0.12 : 0), s * between(0.85, 1), {
        kind: 'ring',
        y: quiet ? between(60, 75) : between(125, 160),
        size: quiet ? 30 : 54,
      });
    if (!words.length) fire(beat(1 + p * 6), 0, { kind: 'peony', y: 150, size: 60 });
  }

  // ---- 第三幕：字幕。音乐放轻，只放慢慢垂下来的金柳，不抢字 ----
  const act3 = beat(25);
  let t = act3 + (lines.length ? 1 : 0);
  for (const text of lines) {
    const until = t + readingTime(text);
    subtitles.push({ t, until, text });
    t = until + 0.7;
  }
  const act4 = lines.length ? act3 + Math.ceil((t - act3 + 1) / BAR) * BAR : act3;
  for (let at = act3, b = 0; at < act4 - 0.01; at += BAR, b++) {
    accompany(at, ['F', 'C', 'G', 'Am'][b % 4], b % 2);
    if (b % 2 === 0) note(at + BEAT * 2, CHORDS[['F', 'C', 'G', 'Am'][b % 4]][3] + 12, 1.6, 0.5, 'bell');
    if (b % 2 === 1)
      fire(at, (b % 4 === 1 ? -1 : 1) * between(0.45, 0.8), { kind: 'willow', y: between(130, 155), size: 60 });
  }

  // ---- 第四幕：压轴 ----
  for (let b = 0; b < FINALE_BARS; b++) accompany(act4 + b * BAR, LOOP[b % 4], b < 1 ? 2 : 3);
  const last = sky[2];
  if (last) word(act4 + BEAT, last, COLORS[5]);
  const calm = last ? 3 : 1; // 有字的时候先等字放完
  for (let b = 0; b < FINALE_BARS; b++) {
    const at = act4 + b * BAR;
    if (b < calm) {
      for (const s of [-1, 1]) fire(at + BEAT * 2, s * between(0.8, 1), { y: last ? 72 : 135, size: last ? 32 : 56 });
      continue;
    }
    // 越往后越密：每小节 4 发加到 8 发，左右来回扫
    const shots = Math.min(8, 4 + b - calm);
    for (let k = 0; k < shots; k++) {
      const sweep = Math.sin((b * 8 + (k * 8) / shots) * 0.8);
      fire(at + (k * BAR) / shots, sweep * 0.95, { kind: ['peony', 'crackle', 'ring', 'peony'][(b + k) % 4] });
    }
  }
  const end = act4 + FINALE_BARS * BAR;
  for (const side of [-1, -0.6, -0.2, 0.2, 0.6, 1])
    fire(end + Math.abs(side) * 0.3, side, { kind: 'willow', y: 188 - Math.abs(side) * 40, size: 82 });
  fire(end, 0, { y: 150, size: 80, colors: ['#ffffff', '#ffd27a'] });
  for (const m of [36, 48, 60, 64, 67, 72]) note(end, m, 5, 0.6, m < 50 ? 'bass' : 'pad');
  [72, 76, 79, 84].forEach((m, i) => note(end + 0.3 + i * 0.3, m + 12, 3, 0.7, 'bell'));

  bursts.sort((a, b) => a.t - b.t);
  notes.sort((a, b) => a.t - b.t);
  // 挑出照亮地面的：大的优先不了，按先后隔开 FLASH_GAP 就行
  let lastFlash = -Infinity;
  for (const b of bursts) {
    b.flash = b.kind !== 'word' && b.size >= 40 && b.t - lastFlash >= FLASH_GAP;
    if (b.flash) lastFlash = b.t;
  }

  // ---- 镜头 ----
  const shots = [
    { t: -20, eye: [3, 1.9, 67], look: [0, 13, 0], fov: 50 },
    { t: -9, eye: [0.5, 1.8, 68], look: [0, 24, -10], fov: 58 },
    { t: 0, eye: [0, 1.8, 70], look: [0, 46, -20], fov: 66 },
    { t: act2 - 2, eye: [-2, 1.8, 70], look: [0, 46, -20], fov: 66 },
    { t: act2 + 1, eye: [0, 1.8, 68], look: [0, 48, -40], fov: 62 },
    { t: act3 - 1, eye: [0, 1.8, 68], look: [0, 48, -40], fov: 62 },
    ...(lines.length
      ? [
          { t: act3 + 4, eye: [1.5, 1.8, 66], look: [0, 34, -20], fov: 60 },
          { t: act4 - 1, eye: [1.5, 1.8, 66], look: [0, 34, -20], fov: 60 },
        ]
      : []),
    { t: act4 + 3, eye: [0, 1.8, 71], look: [0, 48, -20], fov: 68 },
    { t: end + 8, eye: [0, 1.8, 68], look: [0, 40, -20], fov: 64 },
  ];
  return { duration: end + 9, bursts, subtitles, notes, shots };
}

/** 这一秒的镜头：在前后两个位置之间平滑过渡 */
export function shotAt(shots, t) {
  const i = shots.findIndex((s) => s.t > t);
  if (i <= 0) return i ? shots.at(-1) : shots[0];
  const a = shots[i - 1],
    b = shots[i],
    u = (t - a.t) / (b.t - a.t),
    k = u * u * (3 - 2 * u);
  const mix = (p, q) => p + (q - p) * k;
  return {
    eye: a.eye.map((v, j) => mix(v, b.eye[j])),
    look: a.look.map((v, j) => mix(v, b.look[j])),
    fov: mix(a.fov, b.fov),
  };
}
