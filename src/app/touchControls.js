// 触屏操作：左下角虚拟摇杆，右下角「跳」「跑」，跑起来之后多一个「滑铲」。拖动画面转视角、双指缩放在 thirdPersonCamera.js。
import { el } from './ui.js';

const RADIUS = 52; // 摇杆行程（像素）
const DEAD = 0.14; // 中心不响应的比例，手指轻微抖动不会走动

/**
 * 手指相对摇杆中心的位移换算成移动方向。
 * @returns {{x:number, z:number, kx:number, ky:number}} x/z 长度 0~1（z 正 = 往后），kx/ky 是摇杆头的位置
 */
export function stickVector(dx, dy, radius = RADIUS) {
  const len = Math.hypot(dx, dy);
  const k = len > radius ? radius / len : 1;
  const m = Math.min(1, len / radius);
  if (m < DEAD) return { x: 0, z: 0, kx: dx, ky: dy };
  // 推到八成就是正常走路速度，不用一直顶到头
  const strength = Math.min(1, 0.25 + 0.75 * ((m - DEAD) / (0.8 - DEAD)));
  return { x: (dx / len) * strength, z: (dy / len) * strength, kx: dx * k, ky: dy * k };
}

/**
 * @param {HTMLElement} host
 * @param {{onStick:(x:number, z:number)=>void, onJump:()=>void, onSlide:()=>void, onRun:(on:boolean)=>void}} handlers
 */
export function createTouchControls(host, { onStick, onJump, onSlide, onRun }) {
  const knob = el('div', { class: 'stick-knob' });
  const base = el('div', { class: 'stick-base' }, knob);
  const zone = el('div', { class: 'stick-zone', 'aria-label': '移动摇杆' }, base);
  const jump = el('button', { class: 'touch-btn jump', type: 'button' }, '跳');
  const run = el('button', { class: 'touch-btn run', type: 'button', 'aria-pressed': 'false' }, '跑');
  const slide = el('button', { class: 'touch-btn slide hidden', type: 'button' }, '滑铲');
  const layer = el('div', { class: 'touch-controls' }, zone, slide, run, jump);
  host.append(layer);

  let id = null,
    ox = 0,
    oy = 0,
    running = false;

  const release = () => {
    if (id == null) return;
    id = null;
    base.style.transform = knob.style.transform = '';
    base.classList.remove('active');
    onStick(0, 0);
  };
  zone.addEventListener('pointerdown', (e) => {
    if (id != null) return;
    e.preventDefault();
    id = e.pointerId;
    ox = e.clientX;
    oy = e.clientY;
    zone.setPointerCapture(id);
    // 摇杆跟着手指落点走，不用低头找
    const r = base.getBoundingClientRect();
    base.style.transform = `translate(${ox - r.left - r.width / 2}px, ${oy - r.top - r.height / 2}px)`;
    base.classList.add('active');
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const v = stickVector(e.clientX - ox, e.clientY - oy);
    knob.style.transform = `translate(${v.kx}px, ${v.ky}px)`;
    onStick(v.x, v.z);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    zone.addEventListener(type, (e) => {
      if (e.pointerId === id) release();
    });

  // 按下就响应，不等松手
  jump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onJump();
  });
  slide.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onSlide();
  });
  run.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    running = !running;
    run.classList.toggle('active', running);
    slide.classList.toggle('hidden', !running);
    run.setAttribute('aria-pressed', String(running));
    onRun(running);
  });

  return {
    setVisible(v) {
      layer.classList.toggle('hidden', !v);
      if (!v) release();
    },
    dispose() {
      release();
      layer.remove();
    },
  };
}
