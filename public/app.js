// 前端应用：路由 + 面板 + 接口调用
'use strict';
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const Map_ = window.CampusMap;

  const state = {
    token: (() => { try { return localStorage.getItem('ouc_token'); } catch { return null; } })(),
    user: null,
    boards: [],
  };

  // ---------- API ----------
  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    const res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(data.error || '请求失败'); err.status = res.status; throw err; }
    return data;
  }
  function saveToken(t) {
    state.token = t;
    try { t ? localStorage.setItem('ouc_token', t) : localStorage.removeItem('ouc_token'); } catch {}
  }

  // ---------- UI 工具 ----------
  let toastTimer;
  function toast(msg, err) {
    const el = $('#toast'); el.textContent = msg; el.className = 'toast' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }
  const timeAgo = (ts) => {
    const d = (Date.now() - ts) / 1000;
    if (d < 60) return '刚刚';
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
    if (d < 86400 * 7) return Math.floor(d / 86400) + ' 天前';
    return new Date(ts).toLocaleDateString('zh-CN');
  };
  const fmtTime = (ts) => new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const avatar = (name, color, cls = '') => `<span class="avatar ${cls}" style="background:${esc(color)}">${esc((name || '?').slice(0, 1))}</span>`;
  const boardName = (id) => { const b = state.boards.find(b => b.id === id); return b ? `${b.icon} ${b.name}` : id; };
  const placeName = (id) => Map_.placeById(id)?.name || '';
  const placeOptions = (sel) => Map_.PLACES.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${p.name}</option>`).join('');

  const wrap = $('#panel-wrap'), body = $('#panel-body'), title = $('#panel-title');
  function openPanel(t, html) {
    title.textContent = t; body.innerHTML = html; body.scrollTop = 0;
    wrap.classList.remove('hidden'); Map_.pause(true);
  }
  function closePanel() { wrap.classList.add('hidden'); Map_.pause(false); if (location.hash) history.replaceState(null, '', location.pathname); }
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closePanel(); });
  $('#panel-back').addEventListener('click', () => history.length > 1 ? history.back() : closePanel());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wrap.classList.contains('hidden')) closePanel(); });

  function requireLogin() {
    if (state.user) return true;
    location.hash = '#/login';
    toast('请先登录或注册');
    return false;
  }

  // ---------- 路由 ----------
  const routes = [
    [/^#\/community(?:\?(.*))?$/, community],
    [/^#\/post\/(\d+)$/, postDetail],
    [/^#\/new(?:\?(.*))?$/, newPost],
    [/^#\/place\/(\w+)$/, place],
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
    if (!h || h === '#' || h === '#/') { wrap.classList.add('hidden'); Map_.pause(false); return; }
    for (const [re, fn] of routes) {
      const m = h.match(re);
      if (m) {
        try { await fn(...m.slice(1)); } catch (e) { openPanel('出错了', `<div class="empty">${esc(e.message)}</div>`); }
        return;
      }
    }
    closePanel();
  }
  addEventListener('hashchange', render);
  const qs = (s) => Object.fromEntries(new URLSearchParams(s || ''));

  // ---------- 社区 ----------
  function postCard(p) {
    return `<a class="card" href="#/post/${p.id}">
      <div class="row" style="margin-bottom:4px">
        ${p.pinned ? '<span class="tag pin">置顶</span>' : ''}
        <span class="tag">${esc(boardName(p.board))}</span>
        ${p.place ? `<span class="tag">📍${esc(placeName(p.place))}</span>` : ''}
      </div>
      <h3>${esc(p.title)}</h3>
      <p class="muted">${esc(p.body)}${p.body.length >= 140 ? '…' : ''}</p>
      <div class="post-meta">${avatar(p.nickname, p.color)} ${esc(p.nickname)} · ${timeAgo(p.created_at)}
        <span>👍 ${p.like_count}</span><span>💬 ${p.comment_count}</span></div>
    </a>`;
  }

  async function community(query) {
    const q = qs(query);
    const params = new URLSearchParams({ ...(q.board ? { board: q.board } : {}), ...(q.q ? { q: q.q } : {}), sort: q.sort || 'new' });
    const { posts } = await api('/api/posts?' + params);
    const link = (o) => '#/community?' + new URLSearchParams({ ...q, ...o });
    openPanel('💬 校园社区', `
      <form class="row" id="search" style="margin-bottom:12px">
        <input name="q" placeholder="搜索帖子…" value="${esc(q.q || '')}" style="flex:1">
        <button class="btn">搜索</button>
        <a class="btn primary" href="#/new${q.board ? '?board=' + q.board : ''}">✏️ 发帖</a>
      </form>
      <div class="chips">
        <a class="chip ${!q.board ? 'on' : ''}" href="${link({ board: '' })}">全部</a>
        ${state.boards.map(b => `<a class="chip ${q.board === b.id ? 'on' : ''}" href="${link({ board: b.id })}">${b.icon} ${b.name}</a>`).join('')}
      </div>
      <div class="chips">
        <a class="chip ${q.sort !== 'hot' ? 'on' : ''}" href="${link({ sort: 'new' })}">🕒 最新</a>
        <a class="chip ${q.sort === 'hot' ? 'on' : ''}" href="${link({ sort: 'hot' })}">🔥 最热</a>
      </div>
      ${posts.length ? posts.map(postCard).join('') : '<div class="empty">这里还没有帖子，来发第一帖吧！</div>'}
    `);
    $('#search').onsubmit = (e) => { e.preventDefault(); location.hash = link({ q: new FormData(e.target).get('q') }); };
  }

  async function postDetail(id) {
    const { post, comments, liked } = await api('/api/posts/' + id);
    const canDel = (uid) => state.user && (state.user.id === uid || state.user.is_admin);
    openPanel(boardName(post.board), `
      <div class="row" style="margin-bottom:6px">
        ${post.pinned ? '<span class="tag pin">置顶</span>' : ''}
        ${post.place ? `<a class="tag" href="#/place/${post.place}">📍${esc(placeName(post.place))}</a>` : ''}
      </div>
      <h2 style="margin:4px 0 8px">${esc(post.title)}</h2>
      <div class="post-meta"><a class="row" href="#/user/${post.user_id}">${avatar(post.nickname, post.color)} ${esc(post.nickname)}</a> · ${timeAgo(post.created_at)}</div>
      <div class="post-body">${esc(post.body)}</div>
      <div class="row">
        <button class="btn ${liked ? 'primary' : ''}" id="like">👍 <span>${post.like_count}</span></button>
        ${canDel(post.user_id) ? '<button class="btn danger small" id="del-post">删除</button>' : ''}
        ${state.user?.is_admin ? `<button class="btn small" id="pin">${post.pinned ? '取消置顶' : '置顶'}</button>` : ''}
      </div>
      <h3 style="margin:20px 0 4px">评论 (${comments.length})</h3>
      ${comments.map((c, i) => `<div class="comment">
        <div class="post-meta"><a class="row" href="#/user/${c.user_id}">${avatar(c.nickname, c.color)} ${esc(c.nickname)}</a> · ${i + 1} 楼 · ${timeAgo(c.created_at)}
          ${canDel(c.user_id) ? `<button class="btn small danger" data-del-comment="${c.id}">删除</button>` : ''}</div>
        <div class="body">${esc(c.body)}</div></div>`).join('') || '<p class="muted">还没有评论。</p>'}
      <form class="stack" id="comment-form" style="margin-top:12px">
        <textarea name="body" placeholder="${state.user ? '友善发言，理性讨论…' : '登录后参与评论'}" style="min-height:80px"></textarea>
        <div><button class="btn primary">发表评论</button></div>
      </form>
    `);
    $('#like').onclick = async () => {
      if (!requireLogin()) return;
      const r = await api(`/api/posts/${id}/like`, { method: 'POST' });
      $('#like').classList.toggle('primary', r.liked); $('#like span').textContent = r.like_count;
    };
    $('#del-post') && ($('#del-post').onclick = async () => {
      if (!confirm('确定删除这篇帖子？')) return;
      await api('/api/posts/' + id, { method: 'DELETE' }); toast('已删除'); location.hash = '#/community';
    });
    $('#pin') && ($('#pin').onclick = async () => { await api(`/api/posts/${id}/pin`, { method: 'POST' }); render(); });
    body.querySelectorAll('[data-del-comment]').forEach(b => b.onclick = async () => {
      if (!confirm('删除这条评论？')) return;
      await api('/api/comments/' + b.dataset.delComment, { method: 'DELETE' }); render();
    });
    $('#comment-form').onsubmit = async (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      try { await api(`/api/posts/${id}/comments`, { method: 'POST', body: { body: e.target.body.value } }); toast('评论成功'); render(); }
      catch (err) { toast(err.message, true); }
    };
  }

  function newPost(query) {
    if (!requireLogin()) return;
    const q = qs(query);
    openPanel('✏️ 发布帖子', `
      <form class="stack" id="post-form">
        <div class="grid2">
          <label>版块<select name="board">${state.boards.map(b => `<option value="${b.id}" ${q.board === b.id ? 'selected' : ''}>${b.icon} ${b.name}</option>`).join('')}</select></label>
          <label>关联地点（可选）<select name="place"><option value="">不关联</option>${placeOptions(q.place)}</select></label>
        </div>
        <label>标题<input name="title" maxlength="60" placeholder="一句话说清楚" required></label>
        <label>正文<textarea name="body" maxlength="5000" style="min-height:220px" placeholder="分享你的校园生活…" required></textarea></label>
        <div class="row"><button class="btn primary">发布</button><span class="muted">请遵守社区公约，勿发布个人隐私信息。</span></div>
      </form>`);
    $('#post-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { const r = await api('/api/posts', { method: 'POST', body: f }); toast('发布成功'); location.hash = '#/post/' + r.id; }
      catch (err) { toast(err.message, true); }
    };
  }

  // ---------- 地点 ----------
  async function place(id) {
    const p = Map_.placeById(id);
    if (!p) throw new Error('地点不存在');
    const [{ posts }, { events: evs }] = await Promise.all([
      api('/api/posts?place=' + id),
      api('/api/events?from=' + (Date.now() - 3 * 3600e3)),
    ]);
    const here = evs.filter(e => e.place === id);
    openPanel('📍 ' + p.name, `
      <div class="place-hero"><b style="font-size:18px">${esc(p.name)}</b><p>${esc(p.desc)}</p></div>
      ${id === 'beach' ? '<a class="btn" href="#/game" style="margin-bottom:12px">🐚 去赶海拾贝（小游戏）</a>' : ''}
      <div class="row spread"><h3 style="margin:6px 0">📅 近期活动</h3><a class="btn small" href="#/event-new?place=${id}">提交活动</a></div>
      ${here.length ? here.map(eventCard).join('') : '<p class="muted">暂无活动。</p>'}
      <div class="row spread" style="margin-top:14px"><h3 style="margin:6px 0">💬 这里的帖子</h3><a class="btn small primary" href="#/new?place=${id}">在这里发帖</a></div>
      ${posts.length ? posts.map(postCard).join('') : '<p class="muted">还没有人在这里发帖。</p>'}
    `);
  }

  // ---------- 活动 ----------
  function eventCard(e, opts = {}) {
    return `<div class="card">
      <div class="row spread"><h3>${esc(e.title)}</h3>${opts.status ? `<span class="tag ${e.status}">${{ pending: '待审核', approved: '已上线', rejected: '未通过' }[e.status]}</span>` : ''}</div>
      <div class="post-meta">🕒 ${fmtTime(e.start_at)} · <a href="#/place/${e.place}">📍${esc(placeName(e.place))}</a> · 发起人 ${esc(e.nickname)}</div>
      ${e.images.length ? `<div class="event-imgs">${e.images.map(src => `<img src="${src}" alt="活动海报">`).join('')}</div>` : ''}
      <p style="white-space:pre-wrap">${esc(e.body)}</p>
      ${e.review_note ? `<p class="muted">审核备注：${esc(e.review_note)}</p>` : ''}
      ${opts.actions || ''}
    </div>`;
  }

  async function events(query) {
    const q = qs(query);
    const view = q.view || 'month';
    const base = q.d ? new Date(Number(q.d)) : new Date();
    base.setHours(0, 0, 0, 0);
    let from, to;
    if (view === 'day') { from = +base; to = from + 86400e3; }
    else if (view === 'week') { const s = new Date(base); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); from = +s; to = from + 7 * 86400e3; }
    else { const s = new Date(base.getFullYear(), base.getMonth(), 1); from = +s; to = +new Date(base.getFullYear(), base.getMonth() + 1, 1); }
    const { events: evs } = await api(`/api/events?from=${from}&to=${to}`);
    Map_.setMarkers(countMarkers(evs.filter(e => e.start_at >= Date.now() - 3 * 3600e3)));

    const link = (o) => '#/events?' + new URLSearchParams({ view, d: +base, ...o });
    const shift = (n) => {
      const d = new Date(base);
      if (view === 'day') d.setDate(d.getDate() + n); else if (view === 'week') d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n);
      return link({ d: +d });
    };
    const heading = view === 'month' ? `${base.getFullYear()} 年 ${base.getMonth() + 1} 月`
      : view === 'week' ? `${new Date(from).toLocaleDateString('zh-CN')} 起一周` : base.toLocaleDateString('zh-CN', { dateStyle: 'full' });

    let cal = '';
    if (view === 'month') {
      const first = new Date(from); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
      const today = new Date(); today.setHours(0, 0, 0, 0);
      cal = '<div class="cal">' + ['一', '二', '三', '四', '五', '六', '日'].map(d => `<div class="head">${d}</div>`).join('');
      for (let i = 0; i < 42; i++) {
        const d = new Date(start); d.setDate(start.getDate() + i);
        const dayEvs = evs.filter(e => new Date(e.start_at).toDateString() === d.toDateString());
        cal += `<div class="${d.getMonth() !== first.getMonth() ? 'other' : ''} ${+d === +today ? 'today' : ''}" data-day="${+d}">
          ${d.getDate()}${dayEvs.slice(0, 2).map(e => `<span class="dot">${esc(e.title)}</span>`).join('')}${dayEvs.length > 2 ? `<span class="muted">+${dayEvs.length - 2}</span>` : ''}</div>`;
      }
      cal += '</div>';
    }

    openPanel('📅 校园活动', `
      <div class="row spread" style="margin-bottom:10px">
        <div class="chips" style="margin:0">
          ${['day', 'week', 'month'].map(v => `<a class="chip ${view === v ? 'on' : ''}" href="${link({ view: v })}">${{ day: '日', week: '周', month: '月' }[v]}</a>`).join('')}
        </div>
        <div class="row">
          <a class="btn small" href="#/event-new">➕ 提交活动</a>
          ${state.user ? '<a class="btn small" href="#/event-new?mine=1">我的提交</a>' : ''}
          ${state.user?.is_admin ? '<a class="btn small" href="#/review">🛡️ 审核后台</a>' : ''}
        </div>
      </div>
      <div class="row spread" style="margin-bottom:10px">
        <a class="btn small" href="${shift(-1)}">‹ 上一${view === 'day' ? '天' : view === 'week' ? '周' : '月'}</a>
        <b>${heading}</b>
        <a class="btn small" href="${shift(1)}">下一${view === 'day' ? '天' : view === 'week' ? '周' : '月'} ›</a>
      </div>
      ${cal}
      ${evs.length ? evs.map(e => eventCard(e, { actions: `<button class="btn small" data-go="${e.place}">🚀 传送到活动地点</button>` })).join('') : '<div class="empty">这段时间还没有活动。</div>'}
      <p class="muted">活动由同学提交，经管理员审核后显示在日历和地图上（📌）。</p>
    `);
    body.querySelectorAll('[data-day]').forEach(el => el.onclick = () => { location.hash = link({ view: 'day', d: el.dataset.day }); });
    body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { Map_.teleport(b.dataset.go); closePanel(); toast('已传送到 ' + placeName(b.dataset.go)); });
  }

  const countMarkers = (evs) => evs.reduce((m, e) => (m[e.place] = (m[e.place] || 0) + 1, m), {});
  async function refreshMarkers() {
    try { const { events: evs } = await api('/api/events?from=' + (Date.now() - 3 * 3600e3)); Map_.setMarkers(countMarkers(evs)); } catch {}
  }

  async function newEvent(query) {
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
          <label>地点<select name="place">${placeOptions(q.place || 'library')}</select></label>
        </div>
        <label>活动介绍<textarea name="body" maxlength="2000" required placeholder="时间安排、报名方式、注意事项…"></textarea></label>
        <label>活动海报（最多 3 张，自动压缩）<input type="file" accept="image/*" multiple id="imgs"></label>
        <div class="event-imgs" id="previews"></div>
        <div class="row"><button class="btn primary">提交审核</button><span class="muted">管理员审核通过后才会公开显示。</span></div>
      </form>`}
      <h3 style="margin-top:20px">我的提交</h3>
      ${mine.length ? mine.map(e => eventCard(e, { status: true })).join('') : '<p class="muted">还没有提交过活动。</p>'}
    `);
    if (q.mine) return;
    $('#imgs').onchange = async (e) => {
      images.length = 0;
      for (const f of [...e.target.files].slice(0, 3)) images.push(await compress(f));
      $('#previews').innerHTML = images.map(s => `<img src="${s}" alt="">`).join('');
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
        resolve(c.toDataURL('image/jpeg', .8));
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  async function review(query) {
    if (!requireLogin()) return;
    const status = qs(query).status || 'pending';
    const { events: evs } = await api('/api/admin/events?status=' + status);
    openPanel('🛡️ 活动审核后台', `
      <div class="chips">${['pending', 'approved', 'rejected'].map(s => `<a class="chip ${s === status ? 'on' : ''}" href="#/review?status=${s}">${{ pending: '待审核', approved: '已上线', rejected: '已驳回' }[s]}</a>`).join('')}</div>
      ${evs.length ? evs.map(e => eventCard(e, {
        status: true, actions: `<div class="row">
          ${e.status !== 'approved' ? `<button class="btn small primary" data-set="${e.id}:approved">通过并上线</button>` : ''}
          ${e.status !== 'rejected' ? `<button class="btn small danger" data-set="${e.id}:rejected">驳回</button>` : ''}
          ${e.status !== 'pending' ? `<button class="btn small" data-set="${e.id}:pending">退回待审</button>` : ''}
        </div>` })).join('') : '<div class="empty">没有记录。</div>'}
    `);
    body.querySelectorAll('[data-set]').forEach(b => b.onclick = async () => {
      const [id, s] = b.dataset.set.split(':');
      const note = s === 'rejected' ? (prompt('驳回原因（可选）') || '') : '';
      await api('/api/admin/events/' + id, { method: 'POST', body: { status: s, note } });
      toast('已更新'); refreshMarkers(); render();
    });
  }

  // ---------- 账号 ----------
  function login() {
    if (state.user) { location.hash = '#/me'; return; }
    openPanel('👤 登录 / 注册', `
      <div class="chips"><button class="chip on" data-mode="login">登录</button><button class="chip" data-mode="register">注册</button></div>
      <form class="stack" id="auth-form" data-mode="login">
        <label>用户名<input name="username" autocomplete="username" required placeholder="字母、数字或下划线"></label>
        <label class="reg hidden">昵称<input name="nickname" maxlength="16" placeholder="在社区和地图上显示的名字"></label>
        <label>密码<input type="password" name="password" autocomplete="current-password" required placeholder="至少 6 位"></label>
        <div><button class="btn primary" id="auth-btn">登录</button></div>
        <p class="muted">第一个注册的账号自动成为管理员（可审核活动、置顶帖子）。</p>
      </form>`);
    const form = $('#auth-form');
    body.querySelectorAll('[data-mode]').forEach(b => b.tagName === 'BUTTON' && (b.onclick = () => {
      form.dataset.mode = b.dataset.mode;
      body.querySelectorAll('button[data-mode]').forEach(x => x.classList.toggle('on', x === b));
      form.querySelector('.reg').classList.toggle('hidden', b.dataset.mode !== 'register');
      $('#auth-btn').textContent = b.dataset.mode === 'register' ? '注册' : '登录';
    }));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      try {
        const r = await api('/api/' + form.dataset.mode, { method: 'POST', body: f });
        saveToken(r.token); setUser(r.user); toast('欢迎，' + r.user.nickname); location.hash = '#/me';
      } catch (err) { toast(err.message, true); }
    };
  }

  function setUser(u) {
    state.user = u;
    Map_.setMe(u ? u.nickname : '游客', u ? u.color : '#8a94a6');
  }

  async function me() {
    if (!requireLogin()) return;
    const u = state.user;
    const { posts } = await api('/api/users/' + u.id);
    openPanel('👤 个人中心', `
      <div class="row" style="margin-bottom:14px">${avatar(u.nickname, u.color, 'lg')}
        <div><b style="font-size:18px">${esc(u.nickname)}</b> ${u.is_admin ? '<span class="tag pin">管理员</span>' : ''}
          <div class="muted">@${esc(u.username)} · ${new Date(u.created_at).toLocaleDateString('zh-CN')} 加入</div></div></div>
      <form class="stack" id="profile">
        <div class="grid2">
          <label>昵称<input name="nickname" value="${esc(u.nickname)}" maxlength="16"></label>
          <label>地图小人颜色<input type="color" name="color" value="${esc(u.color)}" style="height:40px;padding:2px"></label>
        </div>
        <label>个人简介<input name="bio" value="${esc(u.bio)}" maxlength="120" placeholder="学院 / 年级 / 兴趣…"></label>
        <div class="row"><button class="btn primary">保存资料</button>
          <a class="btn" href="#/event-new?mine=1">我的活动</a>
          ${u.is_admin ? '<a class="btn" href="#/review">🛡️ 审核后台</a>' : ''}
          <button class="btn danger" type="button" id="logout">退出登录</button></div>
      </form>
      <h3 style="margin-top:20px">我的帖子 (${posts.length})</h3>
      ${posts.map(p => `<a class="card" href="#/post/${p.id}"><span class="tag">${esc(boardName(p.board))}</span> ${esc(p.title)} <span class="muted">· ${timeAgo(p.created_at)}</span></a>`).join('') || '<p class="muted">还没有发过帖子。</p>'}
    `);
    $('#profile').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('/api/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); setUser(r.user); toast('已保存'); render(); }
      catch (err) { toast(err.message, true); }
    };
    $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); saveToken(null); setUser(null); toast('已退出'); closePanel(); };
  }

  async function userPage(id) {
    const { user, posts } = await api('/api/users/' + id);
    openPanel('👤 ' + user.nickname, `
      <div class="row" style="margin-bottom:14px">${avatar(user.nickname, user.color, 'lg')}
        <div><b style="font-size:18px">${esc(user.nickname)}</b><div class="muted">${esc(user.bio || '这个同学很神秘，什么都没写。')}</div></div></div>
      <h3>TA 的帖子</h3>
      ${posts.map(p => `<a class="card" href="#/post/${p.id}"><span class="tag">${esc(boardName(p.board))}</span> ${esc(p.title)} <span class="muted">· ${timeAgo(p.created_at)}</span></a>`).join('') || '<p class="muted">暂无。</p>'}
    `);
  }

  // ---------- 小游戏：赶海拾贝 ----------
  async function game() {
    const { top } = await api('/api/scores');
    openPanel('🐚 赶海拾贝', `
      <p class="muted">退潮啦！30 秒内尽可能多地捡起沙滩上的贝壳。🐚 +1，🦀 +3，⭐ +5，小心 🪼 水母 −3。</p>
      <div class="row spread" style="margin:8px 0"><b>得分：<span id="score">0</span></b><b>⏱ <span id="time">30</span>s</b><button class="btn primary" id="start">开始</button></div>
      <div class="game-area" id="area"></div>
      <h3>🏆 排行榜</h3>
      <table class="rank">${top.map((r, i) => `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${avatar(r.nickname, r.color)} ${esc(r.nickname)}</td><td style="text-align:right"><b>${r.score}</b></td></tr>`).join('') || '<tr><td class="muted">还没有成绩，来当第一名！</td></tr>'}</table>
    `);
    const area = $('#area');
    let score = 0, timer, spawner, left;
    const items = [['🐚', 1, 60], ['🦀', 3, 20], ['⭐', 5, 8], ['🪼', -3, 12]];
    const pick = () => { let r = Math.random() * 100; for (const it of items) { if ((r -= it[2]) < 0) return it; } return items[0]; };
    $('#start').onclick = () => {
      score = 0; left = 30; $('#score').textContent = 0; $('#time').textContent = 30; area.innerHTML = '';
      $('#start').disabled = true;
      clearInterval(timer); clearInterval(spawner);
      spawner = setInterval(() => {
        const [ch, pts] = pick();
        const el = document.createElement('span');
        el.className = 'shell'; el.textContent = ch;
        el.style.left = (5 + Math.random() * 85) + '%'; el.style.top = (52 + Math.random() * 38) + '%';
        el.onclick = () => { score = Math.max(0, score + pts); $('#score').textContent = score; el.remove(); };
        area.appendChild(el);
        setTimeout(() => el.remove(), 1400 + Math.random() * 600);
      }, 450);
      timer = setInterval(async () => {
        $('#time').textContent = --left;
        if (left <= 0) {
          clearInterval(timer); clearInterval(spawner); area.innerHTML = `<div class="empty" style="padding-top:120px"><b>本局得分 ${score}</b></div>`;
          $('#start').disabled = false; $('#start').textContent = '再来一局';
          if (state.user) { await api('/api/scores', { method: 'POST', body: { game: 'shell', score } }).catch(() => {}); toast('成绩已记录'); }
          else toast('登录后成绩才会进入排行榜');
        }
      }, 1000);
    };
  }

  // ---------- 设置 ----------
  function settings() {
    openPanel('⚙️ 设置', `
      <h3>快速传送</h3>
      <div class="chips">${Map_.PLACES.map(p => `<button class="chip" data-tp="${p.id}">${p.name}</button>`).join('')}</div>
      <h3>关于</h3>
      <p>「海大西海岸 · 像素校园」是中国海洋大学西海岸校区同学自己的线上社区：在像素地图上逛校园，在社区里聊生活，在日历里找活动。</p>
      <p class="muted">地图为示意图，建筑位置与名称不代表真实校园布局。本站为学生自发项目，与学校官方无关。</p>
    `);
    body.querySelectorAll('[data-tp]').forEach(b => b.onclick = () => { Map_.teleport(b.dataset.tp); closePanel(); toast('已传送到 ' + placeName(b.dataset.tp)); });
  }

  // ---------- 地图交互 ----------
  const promptEl = $('#prompt');
  Map_.on('near', (p) => {
    if (!p) { promptEl.classList.add('hidden'); return; }
    promptEl.innerHTML = `📍 ${esc(p.name)} · 按 <kbd>E</kbd> 或点击进入`;
    promptEl.classList.remove('hidden');
    promptEl.onclick = () => { location.hash = '#/place/' + p.id; };
  });
  Map_.on('enter', (p) => { location.hash = '#/place/' + p.id; });

  // 位置同步 / 在线人数
  async function heartbeat() {
    try {
      const { online } = await api('/api/presence', { method: 'POST', body: Map_.getPos() });
      Map_.setOthers(online.filter(o => o.id !== state.user?.id));
      $('#online').textContent = '🟢 在线 ' + online.length;
    } catch {}
  }

  // ---------- 启动 ----------
  (async function boot() {
    setUser(null);
    try { state.boards = (await api('/api/meta')).boards; } catch {}
    if (state.token) {
      try { const r = await api('/api/me'); if (r.user) setUser(r.user); else saveToken(null); } catch { saveToken(null); }
    }
    refreshMarkers();
    heartbeat(); setInterval(heartbeat, 2000);
    render();
  })();
})();
