// 小地图 + 大地图。
// 小地图：北向上，显示角色位置和朝向；点击切换「附近 / 全校」，滚轮调节附近范围。
// 大地图（M 键）：可缩放（滚轮、+/-）、拖动平移、双击传送，Esc 或 M 关闭。
import { el } from './ui.js';
import { drawPlan } from './planView.js';

const NEAR_MIN = 50, NEAR_MAX = 600; // 小地图「附近」半径范围（米）
const BIG_MAX_SCALE = 10; // 大地图最大放大：像素/米

/**
 * @param {HTMLElement} parent
 * @param {{onTeleport?:(x:number, z:number)=>void, onOpenChange?:(open:boolean)=>void}} [hooks]
 *   onTeleport 的坐标单位是米（校园局部坐标）
 */
export function createMinimap(parent, hooks = {}) {
  const size = 180;
  const canvas = el('canvas', { class: 'minimap', width: size * 2, height: size * 2, title: '小地图（点击切换范围 · 滚轮缩放 · M 打开大地图）' });
  parent.append(canvas);
  const ctx = canvas.getContext('2d');
  let campus = null, base = null, map = null, zoomed = true, voxelSize = 1, nearR = 150;
  let last = { x: 0, z: 0, yaw: 0 }; // 角色位置（米）和朝向

  canvas.addEventListener('click', () => { zoomed = !zoomed; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomed = true;
    nearR = clamp(nearR * Math.exp(e.deltaY * 0.0015), NEAR_MIN, NEAR_MAX);
  }, { passive: false });

  // ---------- 大地图 ----------
  const plan = el('canvas', { class: 'bigmap-plan' });
  const overlay = el('canvas', { class: 'bigmap-overlay' });
  const stage = el('div', { class: 'bigmap-stage' }, plan, overlay);
  const scaleText = el('span', { class: 'bigmap-scale' });
  const btn = (label, title, onclick) => el('button', { class: 'btn', type: 'button', title, onclick }, label);
  const panel = el('div', { class: 'bigmap' },
    el('div', { class: 'bigmap-head' },
      el('strong', {}, '🗺 校园地图'),
      el('span', { class: 'bigmap-hint' }, '滚轮 / + − 缩放 · 拖动平移 · 双击传送 · M / Esc 关闭'),
      el('span', { class: 'spacer' }),
      scaleText,
      btn('＋', '放大', () => zoomBy(1.4)),
      btn('－', '缩小', () => zoomBy(1 / 1.4)),
      btn('📍 我', '回到角色位置', () => { view.cx = last.x; view.cz = last.z; dirty = true; }),
      btn('🏫 全校', '显示整个校园', () => fitAll()),
      btn('✕', '关闭（M）', () => setOpen(false))
    ),
    stage
  );
  const backdrop = el('div', { class: 'bigmap-backdrop', hidden: true }, panel);
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) setOpen(false); });
  parent.append(backdrop);

  let open = false, dirty = true;
  const view = { cx: 0, cz: 0, scale: 1 };
  let W = 0, H = 0;
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  function minScale() {
    const b = campus.bounds;
    return Math.min(W / (b.maxX - b.minX), H / (b.maxZ - b.minZ)) * 0.6;
  }
  function fitAll() {
    const b = campus.bounds;
    view.cx = (b.minX + b.maxX) / 2; view.cz = (b.minZ + b.maxZ) / 2;
    view.scale = minScale() / 0.6 * 0.95;
    dirty = true;
  }
  function zoomBy(k, px = W / 2, py = H / 2) {
    // 以 (px, py) 为中心缩放：该点下的世界坐标保持不动
    const wx = view.cx + (px - W / 2) / view.scale, wz = view.cz + (py - H / 2) / view.scale;
    view.scale = clamp(view.scale * k, minScale(), BIG_MAX_SCALE);
    view.cx = wx - (px - W / 2) / view.scale; view.cz = wz - (py - H / 2) / view.scale;
    dirty = true;
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    overlay.width = W * dpr(); overlay.height = H * dpr();
    dirty = true;
  }
  function setOpen(v) {
    if (v === open || !campus) return;
    open = v;
    backdrop.hidden = !v;
    if (v) {
      resize();
      view.cx = last.x; view.cz = last.z;
      view.scale = clamp(2, minScale(), BIG_MAX_SCALE);
      render();
    }
    hooks.onOpenChange?.(v);
  }

  function render() {
    if (!open) return;
    if (dirty) {
      drawPlan(plan, campus, { width: W, height: H, dpr: dpr(), view, labels: true });
      const m = niceMeters(90 / view.scale);
      scaleText.textContent = `比例尺 ${Math.round(m * view.scale)} px = ${m >= 1000 ? m / 1000 + ' km' : m + ' m'}`;
      dirty = false;
    }
    const c = overlay.getContext('2d');
    c.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    c.clearRect(0, 0, W, H);
    drawArrow(c, W / 2 + (last.x - view.cx) * view.scale, H / 2 + (last.z - view.cz) * view.scale, last.yaw, 1);
    c.fillStyle = 'rgba(0,0,0,.55)'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center';
    c.fillText('N ↑', 26, 26);
  }

  // 拖动平移 / 双击传送
  let drag = null;
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.cx -= (e.clientX - drag.x) / view.scale; view.cz -= (e.clientY - drag.y) / view.scale;
    drag = { x: e.clientX, y: e.clientY };
    dirty = true;
  });
  const endDrag = () => { drag = null; };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  stage.addEventListener('dblclick', (e) => {
    const r = stage.getBoundingClientRect();
    const x = view.cx + (e.clientX - r.left - W / 2) / view.scale, z = view.cz + (e.clientY - r.top - H / 2) / view.scale;
    hooks.onTeleport?.(x, z);
    setOpen(false);
  });
  const onKey = (e) => {
    if (!open) return;
    if (e.code === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomBy(1.4);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomBy(1 / 1.4);
    else return;
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  const onResize = () => { if (open) resize(); };
  window.addEventListener('resize', onResize);

  return {
    get open() { return open; },
    setCampus(c, vs = 1) {
      campus = c; voxelSize = vs;
      const b = c.bounds;
      const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
      const scale = Math.min(1, 2048 / Math.max(w, h)); // 底图每米像素数
      base = document.createElement('canvas');
      map = drawPlan(base, c, { width: Math.round(w * scale), height: Math.round(h * scale), padding: 0 });
    },
    toggleBig() { setOpen(!open); },
    setOpen,
    /** pos：世界方块坐标；yaw：角色朝向（0 = 南） */
    update(pos, yaw) {
      if (!base) return;
      last = { x: pos.x * voxelSize, z: pos.z * voxelSize, yaw };
      render();
      const S = canvas.width;
      ctx.fillStyle = '#c8d6a8';
      ctx.fillRect(0, 0, S, S);
      const [px, pz] = map.toCanvas(last.x, last.z);
      let ax, ay;
      if (zoomed) {
        const r = nearR * map.scale;
        ctx.drawImage(base, px - r, pz - r, r * 2, r * 2, 0, 0, S, S);
        ax = S / 2; ay = S / 2;
      } else {
        const k = Math.min(S / base.width, S / base.height);
        const ox = (S - base.width * k) / 2, oy = (S - base.height * k) / 2;
        ctx.drawImage(base, ox, oy, base.width * k, base.height * k);
        ax = ox + px * k; ay = oy + pz * k;
      }
      drawArrow(ctx, ax, ay, yaw, 1);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('N', S / 2 - 7, 22);
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      canvas.remove(); backdrop.remove();
    }
  };
}

/** 朝向箭头：yaw=0 朝南（屏幕下方） */
function drawArrow(ctx, x, y, yaw, k) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.rotate(-yaw + Math.PI);
  ctx.beginPath();
  ctx.moveTo(0, -14); ctx.lineTo(9, 10); ctx.lineTo(0, 5); ctx.lineTo(-9, 10); ctx.closePath();
  ctx.fillStyle = '#e8432e'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.restore();
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/** 1 / 2 / 5 × 10^n 的整数米 */
export function niceMeters(m) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(m, 1e-6))));
  const n = m / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}
