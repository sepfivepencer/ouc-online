// 小型 DOM 工具
export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v != null) n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
}

let toastTimer = 0;
export function toast(msg, ms = 4000) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

export function hideToast() {
  $('toast').classList.add('hidden');
}

// ---- 加载面板 ----
let busyFraction = null;
let busyCancel = null;

/**
 * 显示加载面板。
 * @param {string} title 标题，例如「正在打开 清华大学」
 * @param {{onCancel?:()=>void}} [opts] 给了 onCancel 就显示 × 按钮（Esc 同效）
 */
export function busyStart(title, { onCancel } = {}) {
  busyFraction = null;
  busyCancel = onCancel || null;
  $('busy-title').textContent = title;
  $('busy-text').textContent = '';
  $('busy-cancel').classList.toggle('hidden', !busyCancel);
  setBar(null);
  $('busy').classList.remove('hidden');
}

/**
 * 更新加载进度。fraction 是 0~1；省略时沿用上一次的进度，从没有过进度时显示不确定进度条。
 * 进度只增不减，避免换服务器重试时进度条倒退。传 null 关闭面板。
 * @param {string|null} msg
 * @param {number} [fraction]
 */
export function busy(msg, fraction) {
  const b = $('busy');
  if (msg == null) {
    b.classList.add('hidden');
    busyFraction = null;
    busyCancel = null;
    return;
  }
  if (b.classList.contains('hidden')) busyStart(msg);
  $('busy-text').textContent = msg;
  if (fraction != null && Number.isFinite(fraction)) {
    busyFraction = Math.max(busyFraction ?? 0, Math.min(1, Math.max(0, fraction)));
  }
  setBar(busyFraction);
}

function setBar(fraction) {
  const bar = $('busy-bar');
  const indeterminate = fraction == null;
  bar.classList.toggle('indeterminate', indeterminate);
  $('busy-fill').style.width = indeterminate ? '' : `${(fraction * 100).toFixed(1)}%`;
  $('busy-pct').textContent = indeterminate ? '' : `${Math.floor(fraction * 100)}%`;
  if (indeterminate) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(Math.floor(fraction * 100)));
}

function cancelBusy() {
  const fn = busyCancel;
  if (!fn) return;
  busyCancel = null;
  $('busy-cancel').classList.add('hidden');
  $('busy-text').textContent = '正在取消…';
  fn();
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (e.target?.closest?.('#busy-cancel')) cancelBusy();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && busyCancel && !$('busy').classList.contains('hidden')) {
        e.preventDefault();
        e.stopPropagation();
        cancelBusy();
      }
    },
    true,
  );
}
