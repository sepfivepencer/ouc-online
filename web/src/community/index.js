// 社区入口：hash 路由（#/community、#/events …）、登录状态恢复、在线心跳。
import { $, state, api, campus, saveToken, setUser, openPanel, closePanel, isPanelOpen, refreshMarkers, esc } from './core.js';
import { community, postDetail, newPost } from './panels/community.js';
import { place } from './panels/place.js';
import { events, newEvent, review } from './panels/events.js';
import { login, me, userPage } from './panels/account.js';
import { game } from './panels/game.js';
import { settings } from './panels/settings.js';

const routes = [
  [/^#\/community(?:\?(.*))?$/, community],
  [/^#\/post\/(\d+)$/, postDetail],
  [/^#\/new(?:\?(.*))?$/, newPost],
  [/^#\/place\/([\w-]+)$/, place],
  [/^#\/events(?:\?(.*))?$/, events],
  [/^#\/event-new(?:\?(.*))?$/, newEvent],
  [/^#\/review(?:\?(.*))?$/, review],
  [/^#\/me$/, me],
  [/^#\/user\/(\d+)$/, userPage],
  [/^#\/login$/, login],
  [/^#\/game$/, game],
  [/^#\/settings$/, settings],
];

async function render() {
  const h = location.hash;
  if (!h || h === '#' || h === '#/') { $('#panel-wrap').classList.add('hidden'); return; }
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      try { await fn(m[1], render); } catch (e) { openPanel('出错了', `<div class="empty">${esc(e.message)}</div>`); }
      return;
    }
  }
  closePanel();
}

async function heartbeat() {
  try {
    const { online } = await api('/api/presence', { method: 'POST', body: campus.getPos() });
    $('#online').textContent = '🟢 在线 ' + online.length;
  } catch {
    $('#online').textContent = '⚪ 离线';
  }
}

/** @param {{ places, teleport, setMarkers, getPos }} adapter 3D 校园提供的接口 */
export async function startCommunity(adapter) {
  Object.assign(campus, adapter);

  const wrap = $('#panel-wrap');
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closePanel(); });
  $('#panel-back').addEventListener('click', () => (history.length > 1 ? history.back() : closePanel()));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isPanelOpen()) closePanel(); });
  addEventListener('hashchange', render);

  setUser(null);
  try { state.boards = (await api('/api/meta')).boards; } catch {}
  if (state.token) {
    try { const r = await api('/api/me'); if (r.user) setUser(r.user); else saveToken(null); } catch { saveToken(null); }
  }
  refreshMarkers();
  heartbeat(); setInterval(heartbeat, 5000);
  render();
}
