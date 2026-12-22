// 首页背景：像素天空，48 秒走完一天（日出、白天、黄昏、星夜），云朵漂移，左上角像素时钟。
// 低分辨率 canvas 放大显示；首页隐藏或标签页切到后台时停止绘制；系统「减弱动态效果」时只画一帧静态画面。

/** 像素放大倍数：canvas 按屏幕的 1/PX 绘制 */
const PX = 4;
/** 一天的时长（毫秒） */
export const DAY_MS = 48000;
/** 静态画面使用的时刻（上午） */
const STILL_T = 0.35;
/** 动画从清晨开始 */
const START_T = 0.22;

/** @typedef {[number, number, number]} RGB */

/** @param {string} h  #rrggbb @returns {RGB} */
const hex = (h) => /** @type {RGB} */ ([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
/** @param {RGB} a @param {RGB} b @param {number} t @returns {RGB} */
const mix = (a, b, t) => /** @type {RGB} */ (a.map((v, i) => Math.round(v + (b[i] - v) * t)));
/** @param {RGB} a */
const rgb = (a) => `rgb(${a.join(',')})`;

/** 一天的关键帧：[时刻 0-1, 天顶色, 地平线色] */
const KEYS = /** @type {[number, RGB, RGB][]} */ (
  [
    [0, '#0d1330', '#26305c'],
    [0.2, '#33407a', '#f39a6b'],
    [0.28, '#5fa8e6', '#ffd9a0'],
    [0.5, '#4f9ee8', '#bfe4ff'],
    [0.72, '#5a86d6', '#ffc48a'],
    [0.8, '#4a3a7a', '#ff7a5a'],
    [0.9, '#141a3d', '#2e3566'],
    [1, '#0d1330', '#26305c'],
  ].map(([t, a, b]) => [t, hex(a), hex(b)])
);

/**
 * 某一时刻的天顶色和地平线色
 * @param {number} t 一天中的时刻，0-1（0 = 午夜）
 * @returns {[RGB, RGB]}
 */
export function skyColors(t) {
  t = ((t % 1) + 1) % 1;
  let i = 0;
  while (KEYS[i + 1][0] < t) i++;
  const [a, b] = [KEYS[i], KEYS[i + 1]];
  const f = (t - a[0]) / (b[0] - a[0] || 1);
  return [mix(a[1], b[1], f), mix(a[2], b[2], f)];
}

/**
 * 夜晚程度，0 = 白天，1 = 深夜（决定星星亮度）
 * @param {number} t
 */
export function nightness(t) {
  if (t < 0.22 || t > 0.82) return 1;
  if (t < 0.3) return (0.3 - t) / 0.08;
  if (t > 0.74) return (t - 0.74) / 0.08;
  return 0;
}

/**
 * 像素时钟文字
 * @param {number} t
 */
export function clockText(t) {
  const min = Math.floor((((t % 1) + 1) % 1) * 1440);
  const h = Math.floor(min / 60),
    m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m - (m % 10)).padStart(2, '0')}`;
}

/** 固定种子的伪随机数，保证每次打开画面一致 */
function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * 在容器里创建像素天空
 * @param {HTMLElement} host 首页容器
 * @returns {{start:()=>void, stop:()=>void}}
 */
export function createHomeSky(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'home-sky';
  canvas.setAttribute('aria-hidden', 'true');
  const clock = document.createElement('div');
  clock.className = 'home-clock';
  clock.setAttribute('aria-hidden', 'true');
  host.prepend(canvas, clock);
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const rnd = seeded(7);
  const stars = Array.from({ length: 90 }, () => [rnd(), rnd() * 0.6, rnd() * 6]);
  const clouds = Array.from({ length: 7 }, () => ({
    x: rnd(),
    y: 0.08 + rnd() * 0.35,
    w: (14 + rnd() * 22) | 0,
    v: 0.00004 + rnd() * 0.00008,
  }));
  const hills = /** @type {[number, RGB][]} */ ([
    [0.62, hex('#3d7a3f')],
    [0.7, hex('#4f8a46')],
    [0.78, hex('#5e9e52')],
  ]);
  const NIGHT = hex('#141a32');

  let W = 0,
    H = 0,
    raf = 0,
    running = false,
    last = 0,
    clockShown = '';

  function fit() {
    W = canvas.width = Math.ceil(window.innerWidth / PX);
    H = canvas.height = Math.ceil(window.innerHeight / PX);
  }

  function disc(cx, cy, r, col) {
    g.fillStyle = col;
    for (let y = -r; y <= r; y++) {
      const w = Math.round(Math.sqrt(r * r - y * y));
      g.fillRect(cx - w, cy + y, w * 2, 1);
    }
  }

  function cloud(x, y, w, col) {
    g.fillStyle = col;
    g.fillRect(x, y + 3, w, 4);
    g.fillRect(x + 3, y + 1, w - 8, 3);
    g.fillRect(x + 6, y, w - 14, 2);
    g.fillStyle = 'rgba(0,0,0,.08)';
    g.fillRect(x, y + 6, w, 1);
  }

  /** @param {number} ms 动画时间 @param {number} dt 距上一帧（毫秒） */
  function draw(ms, dt) {
    const still = motion.matches;
    const t = still ? STILL_T : (ms / DAY_MS + START_T) % 1;
    const [top, bot] = skyColors(t);
    const bands = 10,
      skyH = H * 0.72;
    for (let i = 0; i < bands; i++) {
      g.fillStyle = rgb(mix(top, bot, i / (bands - 1)));
      g.fillRect(0, Math.floor((skyH * i) / bands), W, Math.ceil(skyH / bands) + 1);
    }

    const night = nightness(t);
    if (night > 0) {
      for (const [sx, sy, p] of stars) {
        g.fillStyle = `rgba(255,255,230,${night * (0.5 + 0.5 * Math.sin(ms / 400 + p))})`;
        g.fillRect((sx * W) | 0, (sy * H) | 0, 1, 1);
      }
    }

    // 太阳白天走一段弧线，月亮夜里走另一段
    const day = t > 0.2 && t < 0.82;
    const p = day ? (t - 0.2) / 0.62 : ((t + 0.18) % 1) / 0.38;
    const bx = (W * (0.08 + 0.84 * p)) | 0;
    const by = (H * 0.7 - Math.sin(p * Math.PI) * H * 0.55) | 0;
    if (day) {
      disc(bx, by, 9, 'rgba(255,220,120,.25)');
      disc(bx, by, 6, '#ffd34d');
      disc(bx - 1, by - 1, 3, '#fff2a8');
    } else {
      disc(bx, by, 5, '#eef0ff');
      disc(bx + 2, by - 1, 4, rgb(top));
    }

    const cloudCol = day ? '#ffffff' : '#7c86b8';
    for (const k of clouds) {
      if (!still) k.x = (k.x + k.v * dt) % 1.3;
      cloud(((k.x - 0.2) * W) | 0, (k.y * H) | 0, k.w, cloudCol);
    }

    hills.forEach(([y, col], j) => {
      g.fillStyle = rgb(day ? col : mix(col, NIGHT, 0.6));
      for (let x = 0; x < W; x += 2) {
        const h = Math.round(Math.sin(x / (18 + j * 7) + j) * 3 + Math.sin(x / 7 + j * 3) * 1.4);
        g.fillRect(x, (H * y + h) | 0, 2, H);
      }
    });

    const text = clockText(t);
    if (text !== clockShown) clock.textContent = clockShown = text;
  }

  let anim = 0;
  function frame(now) {
    const dt = Math.min(64, now - last);
    last = now;
    anim += dt;
    draw(anim, dt);
    raf = running && !motion.matches ? requestAnimationFrame(frame) : 0;
  }

  function kick() {
    if (!running || raf) return;
    if (document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  window.addEventListener('resize', () => {
    fit();
    if (running) {
      pause();
      kick();
    }
  });
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : kick()));
  motion.addEventListener?.('change', () => {
    pause();
    kick();
  });
  fit();

  return {
    start() {
      running = true;
      kick();
    },
    stop() {
      running = false;
      pause();
    },
  };
}
