// 校园活动：日/周/月日历、提交活动、管理员审核。
import { $, esc, qs, api, state, toast, fmtTime, placeName, placeOptions, openPanel, panelBody, requireLogin, campus, countMarkers, refreshMarkers, teleport } from '../core.js';

export function eventCard(e, opts = {}) {
  return `<div class="card">
    <div class="row spread"><h3>${esc(e.title)}</h3>${opts.status ? `<span class="tag ${e.status}">${{ pending: '待审核', approved: '已上线', rejected: '未通过' }[e.status]}</span>` : ''}</div>
    <div class="post-meta">🕒 ${fmtTime(e.start_at)} · <a href="#/place/${e.place}">📍${esc(placeName(e.place))}</a> · 发起人 ${esc(e.nickname)}</div>
    ${e.images.length ? `<div class="event-imgs">${e.images.map((src) => `<img src="${src}" alt="活动海报">`).join('')}</div>` : ''}
    <p style="white-space:pre-wrap">${esc(e.body)}</p>
    ${e.review_note ? `<p class="muted">审核备注：${esc(e.review_note)}</p>` : ''}
    ${opts.actions || ''}
  </div>`;
}

export async function events(query) {
  const q = qs(query);
  const view = q.view || 'month';
  const base = q.d ? new Date(Number(q.d)) : new Date();
  base.setHours(0, 0, 0, 0);
  let from, to;
  if (view === 'day') { from = +base; to = from + 86400e3; }
  else if (view === 'week') { const s = new Date(base); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); from = +s; to = from + 7 * 86400e3; }
  else { const s = new Date(base.getFullYear(), base.getMonth(), 1); from = +s; to = +new Date(base.getFullYear(), base.getMonth() + 1, 1); }
  const { events: evs } = await api(`/api/events?from=${from}&to=${to}`);
  campus.setMarkers(countMarkers(evs.filter((e) => e.start_at >= Date.now() - 3 * 3600e3)));

  const link = (o) => '#/events?' + new URLSearchParams({ view, d: +base, ...o });
  const shift = (n) => {
    const d = new Date(base);
    if (view === 'day') d.setDate(d.getDate() + n); else if (view === 'week') d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n);
    return link({ d: +d });
  };
  const unit = view === 'day' ? '天' : view === 'week' ? '周' : '月';
  const heading = view === 'month' ? `${base.getFullYear()} 年 ${base.getMonth() + 1} 月`
    : view === 'week' ? `${new Date(from).toLocaleDateString('zh-CN')} 起一周` : base.toLocaleDateString('zh-CN', { dateStyle: 'full' });

  let cal = '';
  if (view === 'month') {
    const first = new Date(from); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    cal = '<div class="cal">' + ['一', '二', '三', '四', '五', '六', '日'].map((d) => `<div class="head">${d}</div>`).join('');
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const dayEvs = evs.filter((e) => new Date(e.start_at).toDateString() === d.toDateString());
      cal += `<div class="${d.getMonth() !== first.getMonth() ? 'other' : ''} ${+d === +today ? 'today' : ''}" data-day="${+d}">
        ${d.getDate()}${dayEvs.slice(0, 2).map((e) => `<span class="dot">${esc(e.title)}</span>`).join('')}${dayEvs.length > 2 ? `<span class="muted">+${dayEvs.length - 2}</span>` : ''}</div>`;
    }
    cal += '</div>';
  }

  openPanel('📅 校园活动', `
    <div class="row spread" style="margin-bottom:10px">
      <div class="chips" style="margin:0">
        ${['day', 'week', 'month'].map((v) => `<a class="chip ${view === v ? 'on' : ''}" href="${link({ view: v })}">${{ day: '日', week: '周', month: '月' }[v]}</a>`).join('')}
      </div>
      <div class="row">
        <a class="btn small" href="#/event-new">➕ 提交活动</a>
        ${state.user ? '<a class="btn small" href="#/event-new?mine=1">我的提交</a>' : ''}
        ${state.user?.is_admin ? '<a class="btn small" href="#/review">🛡️ 审核后台</a>' : ''}
      </div>
    </div>
    <div class="row spread" style="margin-bottom:10px">
      <a class="btn small" href="${shift(-1)}">‹ 上一${unit}</a>
      <b>${heading}</b>
      <a class="btn small" href="${shift(1)}">下一${unit} ›</a>
    </div>
    ${cal}
    ${evs.length ? evs.map((e) => eventCard(e, { actions: `<button class="btn small" data-go="${e.place}">🚀 飞到活动地点</button>` })).join('') : '<div class="empty">这段时间还没有活动。</div>'}
    <p class="muted">活动由同学提交，经管理员审核后显示在日历和 3D 校园的建筑标签上（📌）。</p>
  `);
  const body = panelBody();
  body.querySelectorAll('[data-day]').forEach((el) => el.onclick = () => { location.hash = link({ view: 'day', d: el.dataset.day }); });
  body.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => teleport(b.dataset.go));
}

export async function newEvent(query) {
  if (!requireLogin()) return;
  const q = qs(query);
  const { events: mine } = await api('/api/events/mine');
  const images = [];
  const dt = new Date(Date.now() + 86400e3); dt.setMinutes(0, 0, 0);
  const local = new Date(dt - dt.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  openPanel('➕ 提交校园活动', `
    ${q.mine ? '' : `<form class="stack" id="event-form">
      <label>活动名称<input name="title" maxlength="40" required></label>
      <div class="grid2">
        <label>开始时间<input type="datetime-local" name="start" value="${local}" required></label>
        <label>地点<select name="place">${placeOptions(q.place || 'learning-complex')}</select></label>
      </div>
      <label>活动介绍<textarea name="body" maxlength="2000" required placeholder="时间安排、报名方式、注意事项…"></textarea></label>
      <label>活动海报（最多 3 张，自动压缩）<input type="file" accept="image/*" multiple id="imgs"></label>
      <div class="event-imgs" id="previews"></div>
      <div class="row"><button class="btn primary">提交审核</button><span class="muted">管理员审核通过后才会公开显示。</span></div>
    </form>`}
    <h3 style="margin-top:20px">我的提交</h3>
    ${mine.length ? mine.map((e) => eventCard(e, { status: true })).join('') : '<p class="muted">还没有提交过活动。</p>'}
  `);
  if (q.mine) return;
  $('#imgs').onchange = async (e) => {
    images.length = 0;
    for (const f of [...e.target.files].slice(0, 3)) images.push(await compress(f));
    $('#previews').innerHTML = images.map((s) => `<img src="${s}" alt="">`).join('');
  };
  $('#event-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api('/api/events', { method: 'POST', body: { title: f.title, body: f.body, place: f.place, start_at: new Date(f.start).getTime(), images } });
      toast('已提交，等待审核'); location.hash = '#/event-new?mine=1';
    } catch (err) { toast(err.message, true); }
  };
}

function compress(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const max = 900, r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * r; c.height = img.height * r;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export async function review(query, rerender) {
  if (!requireLogin()) return;
  const status = qs(query).status || 'pending';
  const { events: evs } = await api('/api/admin/events?status=' + status);
  openPanel('🛡️ 活动审核后台', `
    <div class="chips">${['pending', 'approved', 'rejected'].map((s) => `<a class="chip ${s === status ? 'on' : ''}" href="#/review?status=${s}">${{ pending: '待审核', approved: '已上线', rejected: '已驳回' }[s]}</a>`).join('')}</div>
    ${evs.length ? evs.map((e) => eventCard(e, {
      status: true, actions: `<div class="row">
        ${e.status !== 'approved' ? `<button class="btn small primary" data-set="${e.id}:approved">通过并上线</button>` : ''}
        ${e.status !== 'rejected' ? `<button class="btn small danger" data-set="${e.id}:rejected">驳回</button>` : ''}
        ${e.status !== 'pending' ? `<button class="btn small" data-set="${e.id}:pending">退回待审</button>` : ''}
      </div>` })).join('') : '<div class="empty">没有记录。</div>'}
  `);
  panelBody().querySelectorAll('[data-set]').forEach((b) => b.onclick = async () => {
    const [id, s] = b.dataset.set.split(':');
    const note = s === 'rejected' ? (prompt('驳回原因（可选）') || '') : '';
    await api('/api/admin/events/' + id, { method: 'POST', body: { status: s, note } });
    toast('已更新'); refreshMarkers(); rerender();
  });
}
