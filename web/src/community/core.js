// 社区模块公共部分：接口、登录状态、面板、提示、格式化工具，以及和 3D 校园的连接。
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const qs = (s) => Object.fromEntries(new URLSearchParams(s || ''));

export const state = {
  token: (() => { try { return localStorage.getItem('ouc_token'); } catch { return null; } })(),
  user: null,
  boards: [],
};

// 由 main.js 注入：{ places, teleport(id), setMarkers(counts), getPos() }
export const campus = {
  places: [],
  teleport() {},
  setMarkers() {},
  getPos: () => ({ x: 0, y: 0 }),
};
export const placeById = (id) => campus.places.find((p) => p.id === id);
export const placeName = (id) => placeById(id)?.name || '';

const CAT_NAMES = { academic: '教学科研', living: '生活宿舍', sports: '文体地标', marine: '涉海设施' };
export const placeOptions = (sel) => Object.entries(CAT_NAMES).map(([cat, label]) =>
  `<optgroup label="${label}">${campus.places.filter((p) => p.cat === cat)
    .map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');

// ---------- 接口 ----------
export async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || '请求失败'); err.status = res.status; throw err; }
  return data;
}
export function saveToken(t) {
  state.token = t;
  try { t ? localStorage.setItem('ouc_token', t) : localStorage.removeItem('ouc_token'); } catch {}
}
export function setUser(u) {
  state.user = u;
  const btn = $('#btn-me');
  if (btn) btn.innerHTML = u ? `<span class="avatar" style="background:${esc(u.color)}">${esc(u.nickname.slice(0, 1))}</span><span class="label">${esc(u.nickname)}</span>` : '👤<span class="label">登录</span>';
}

// ---------- 提示与格式化 ----------
let toastTimer;
export function toast(msg, err) {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}
export const timeAgo = (ts) => {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return '刚刚';
  if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
  if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
  if (d < 86400 * 7) return Math.floor(d / 86400) + ' 天前';
  return new Date(ts).toLocaleDateString('zh-CN');
};
export const fmtTime = (ts) => new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
export const avatar = (name, color, cls = '') => `<span class="avatar ${cls}" style="background:${esc(color)}">${esc((name || '?').slice(0, 1))}</span>`;
export const boardName = (id) => { const b = state.boards.find((b) => b.id === id); return b ? `${b.icon} ${b.name}` : id; };

// ---------- 面板 ----------
const wrap = () => $('#panel-wrap');
export const panelBody = () => $('#panel-body');
export function openPanel(t, html) {
  $('#panel-title').textContent = t;
  const body = panelBody();
  body.innerHTML = html; body.scrollTop = 0;
  wrap().classList.remove('hidden');
}
export function closePanel() {
  wrap().classList.add('hidden');
  // 只去掉 #/路由，保留 ?b= 等查询参数
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}
export const isPanelOpen = () => !wrap().classList.contains('hidden');

export function requireLogin() {
  if (state.user) return true;
  location.hash = '#/login';
  toast('请先登录或注册');
  return false;
}

export const countMarkers = (evs) => evs.reduce((m, e) => (m[e.place] = (m[e.place] || 0) + 1, m), {});
export async function refreshMarkers() {
  try { const { events } = await api('/api/events?from=' + (Date.now() - 3 * 3600e3)); campus.setMarkers(countMarkers(events)); } catch {}
}
export function teleport(id) {
  campus.teleport(id);
  closePanel();
  toast('已飞到 ' + placeName(id));
}
