// 首页：搜索学校（只在提交时请求）、最近访问、内置示例
import { $, el } from './ui.js';
import { searchSchools } from '../data/nominatim.js';
import { BUILTIN_SCHOOLS } from '../data/builtinSchools.js';
import { getRecent } from '../data/cache.js';
import { createHomeSky } from './homeSky.js';

/**
 * @param {{onOpen:(school:object)=>void}} handlers
 */
export function setupHome({ onOpen }) {
  const status = $('search-status');
  const results = $('search-results');
  let searching = false;

  const item = (s, extra) => el('li', {},
    el('button', { class: 'item', type: 'button', onclick: () => onOpen(s) },
      el('span', { class: 'item-name' }, s.name),
      el('span', { class: 'item-sub' }, [s.city, s.country].filter(Boolean).join(' · ') + (extra || ''))));

  $('search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (searching) return;
    const q = $('search-input').value.trim();
    if (q.length < 2) { status.textContent = '请输入至少 2 个字'; return; }
    searching = true;
    status.textContent = '正在搜索…';
    results.replaceChildren();
    try {
      const list = await searchSchools(q);
      status.textContent = list.length ? `找到 ${list.length} 个结果，请选择：` : '没有找到，换个名称试试（可以用英文或全称）';
      results.replaceChildren(...list.map((s) => item(s, s.isSchool ? '' : ' · 非学校')));
    } catch (err) {
      status.textContent = `搜索失败：${err.message}`;
    } finally {
      searching = false;
    }
  });

  $('builtin-list').replaceChildren(...BUILTIN_SCHOOLS.map((s) => item(s)));
  if (!BUILTIN_SCHOOLS.length) $('builtin-section').classList.add('hidden');

  async function refreshRecent() {
    const recent = await getRecent();
    $('recent-section').classList.toggle('hidden', !recent.length);
    $('recent-list').replaceChildren(...recent.map((s) => item(s)));
  }
  refreshRecent();

  const sky = createHomeSky($('home'));
  sky.start();

  return {
    show() { $('home').classList.remove('hidden'); sky.start(); refreshRecent(); },
    hide() { $('home').classList.add('hidden'); sky.stop(); }
  };
}
