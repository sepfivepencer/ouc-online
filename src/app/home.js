// 首页：搜索学校（只在提交时请求）、最近访问、内置示例
import { $, el } from './ui.js';
import { searchSchools, findAliasCandidates, loadAliases, parseOsmRef, SEARCH_HINT } from '../data/nominatim.js';
import { BUILTIN_SCHOOLS } from '../data/builtinSchools.js';
import { getRecent } from '../data/cache.js';
import { createHomeSky } from './homeSky.js';
import { isTouch } from './device.js';

/**
 * @param {{onOpen:(school:object)=>void}} handlers
 */
/** 最近访问先显示这么多，其余的点一下再展开 */
const RECENT_SHOWN = 8;

export function setupHome({ onOpen }) {
  const status = $('search-status');
  const results = $('search-results');
  let searching = false;
  if (isTouch()) $('search-input').placeholder = '例如：武汉大学';

  const item = (s, extra) =>
    el(
      'li',
      {},
      el(
        'button',
        { class: 'item', type: 'button', onclick: () => onOpen(s) },
        el('span', { class: 'item-name' }, s.name),
        el('span', { class: 'item-sub' }, [s.city, s.country].filter(Boolean).join(' · ') + (extra || '')),
      ),
    );

  $('search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (searching) return;
    const q = $('search-input').value.trim();
    if (q.length < 2 && !parseOsmRef(q)) {
      status.textContent = '请输入至少 2 个字';
      return;
    }
    searching = true;
    if (isTouch()) $('search-input').blur(); // 收起键盘，露出结果
    const show = (list) => results.replaceChildren(...list.map((s) => item(s, s.isSchool ? '' : ' · 非学校')));
    // 内置别名（常见高校）不用等网络，先显示出来
    status.textContent = '正在搜索…';
    const local = parseOsmRef(q) ? [] : findAliasCandidates(q, await loadAliases());
    show(local);
    status.textContent = local.length ? '正在搜索更多结果…（可以直接选择下面的学校）' : '正在搜索…';
    try {
      const list = await searchSchools(q, {
        onStatus: (t) => {
          status.textContent = t;
        },
      });
      status.textContent = list.length ? `找到 ${list.length} 个结果，请选择：` : `没有找到。${SEARCH_HINT}`;
      show(list);
    } catch (err) {
      status.textContent = `搜索失败：${err.message}。${SEARCH_HINT}`;
    } finally {
      searching = false;
    }
  });

  $('builtin-list').replaceChildren(...BUILTIN_SCHOOLS.map((s) => item(s)));
  if (!BUILTIN_SCHOOLS.length) $('builtin-section').classList.add('hidden');

  async function refreshRecent() {
    const recent = await getRecent();
    $('recent-section').classList.toggle('hidden', !recent.length);
    const rows = recent.map((s) => item(s));
    $('recent-list').replaceChildren(...rows.slice(0, RECENT_SHOWN));
    if (rows.length > RECENT_SHOWN) {
      const more = el(
        'li',
        {},
        el(
          'button',
          { type: 'button', class: 'btn', onclick: () => more.replaceWith(...rows.slice(RECENT_SHOWN)) },
          `显示全部 ${rows.length} 所`,
        ),
      );
      $('recent-list').append(more);
    }
  }
  refreshRecent();

  const sky = createHomeSky($('home'));
  sky.start();

  return {
    show() {
      $('home').classList.remove('hidden');
      sky.start();
      refreshRecent();
    },
    hide() {
      $('home').classList.add('hidden');
      sky.stop();
    },
    refreshRecent,
  };
}
