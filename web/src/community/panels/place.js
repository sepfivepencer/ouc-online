// 地点页：某栋建筑的近期活动和关联帖子。
import { esc, api, placeById, openPanel, panelBody, teleport } from '../core.js';
import { postCard } from './community.js';
import { eventCard } from './events.js';

export async function place(id) {
  const p = placeById(id);
  if (!p) throw new Error('地点不存在');
  const [{ posts }, { events }] = await Promise.all([
    api('/api/posts?place=' + id),
    api('/api/events?from=' + (Date.now() - 3 * 3600e3)),
  ]);
  const here = events.filter((e) => e.place === id);
  openPanel('📍 ' + p.name, `
    <div class="place-hero"><b style="font-size:18px">${esc(p.name)}</b><p>${esc(p.desc)}</p>
      <button class="btn small" id="fly-here" style="margin-top:10px">🚀 在 3D 校园中查看</button></div>
    ${p.cat === 'marine' ? '<a class="btn" href="#/game" style="margin-bottom:12px">🐚 去赶海拾贝（小游戏）</a>' : ''}
    <div class="row spread"><h3 style="margin:6px 0">📅 近期活动</h3><a class="btn small" href="#/event-new?place=${id}">提交活动</a></div>
    ${here.length ? here.map((e) => eventCard(e)).join('') : '<p class="muted">暂无活动。</p>'}
    <div class="row spread" style="margin-top:14px"><h3 style="margin:6px 0">💬 这里的帖子</h3><a class="btn small primary" href="#/new?place=${id}">在这里发帖</a></div>
    ${posts.length ? posts.map(postCard).join('') : '<p class="muted">还没有人在这里发帖。</p>'}
  `);
  panelBody().querySelector('#fly-here').onclick = () => teleport(id);
}
