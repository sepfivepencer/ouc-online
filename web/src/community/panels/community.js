// 校园社区：帖子列表、详情、发帖。
import { $, esc, qs, api, state, toast, timeAgo, avatar, boardName, placeName, placeOptions, openPanel, panelBody, requireLogin } from '../core.js';

export function postCard(p) {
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

export async function community(query) {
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
      ${state.boards.map((b) => `<a class="chip ${q.board === b.id ? 'on' : ''}" href="${link({ board: b.id })}">${b.icon} ${b.name}</a>`).join('')}
    </div>
    <div class="chips">
      <a class="chip ${q.sort !== 'hot' ? 'on' : ''}" href="${link({ sort: 'new' })}">🕒 最新</a>
      <a class="chip ${q.sort === 'hot' ? 'on' : ''}" href="${link({ sort: 'hot' })}">🔥 最热</a>
    </div>
    ${posts.length ? posts.map(postCard).join('') : '<div class="empty">这里还没有帖子，来发第一帖吧！</div>'}
  `);
  $('#search').onsubmit = (e) => { e.preventDefault(); location.hash = link({ q: new FormData(e.target).get('q') }); };
}

export async function postDetail(id, rerender) {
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
  $('#pin') && ($('#pin').onclick = async () => { await api(`/api/posts/${id}/pin`, { method: 'POST' }); rerender(); });
  panelBody().querySelectorAll('[data-del-comment]').forEach((b) => b.onclick = async () => {
    if (!confirm('删除这条评论？')) return;
    await api('/api/comments/' + b.dataset.delComment, { method: 'DELETE' }); rerender();
  });
  $('#comment-form').onsubmit = async (e) => {
    e.preventDefault();
    if (!requireLogin()) return;
    try { await api(`/api/posts/${id}/comments`, { method: 'POST', body: { body: e.target.body.value } }); toast('评论成功'); rerender(); }
    catch (err) { toast(err.message, true); }
  };
}

export function newPost(query) {
  if (!requireLogin()) return;
  const q = qs(query);
  openPanel('✏️ 发布帖子', `
    <form class="stack" id="post-form">
      <div class="grid2">
        <label>版块<select name="board">${state.boards.map((b) => `<option value="${b.id}" ${q.board === b.id ? 'selected' : ''}>${b.icon} ${b.name}</option>`).join('')}</select></label>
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
