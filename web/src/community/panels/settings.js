// 设置：快速飞到某栋建筑、关于本站。
import { esc, campus, openPanel, panelBody, teleport } from '../core.js';

const CATS = { academic: '教学科研', living: '生活宿舍', sports: '文体地标', marine: '涉海设施' };

export function settings() {
  openPanel('⚙️ 设置', `
    <h3>快速飞到</h3>
    ${Object.entries(CATS).map(([cat, label]) => `<p class="muted" style="margin:8px 0 4px">${label}</p>
      <div class="chips">${campus.places.filter((p) => p.cat === cat).map((p) => `<button class="chip" data-tp="${p.id}">${esc(p.name)}</button>`).join('')}</div>`).join('')}
    <h3>关于</h3>
    <p>「海大西海岸 · 3D 数字校园」是中国海洋大学西海岸校区同学自己的线上社区：在 3D 校园里逛建筑，在社区里聊生活，在日历里找活动。</p>
    <p class="muted">建筑位置按卫星图校准，模型为示意。本站为学生自发项目，与学校官方无关。</p>
  `);
  panelBody().querySelectorAll('[data-tp]').forEach((b) => b.onclick = () => teleport(b.dataset.tp));
}
