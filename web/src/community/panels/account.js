// 账号：登录/注册、个人中心、用户主页。
import { $, esc, api, state, toast, timeAgo, avatar, boardName, openPanel, panelBody, closePanel, requireLogin, saveToken, setUser } from '../core.js';

export function login() {
  if (state.user) { location.hash = '#/me'; return; }
  openPanel('👤 登录 / 注册', `
    <div class="chips"><button class="chip on" data-mode="login">登录</button><button class="chip" data-mode="register">注册</button></div>
    <form class="stack" id="auth-form" data-mode="login">
      <label>用户名<input name="username" autocomplete="username" required placeholder="字母、数字或下划线"></label>
      <label class="reg hidden">昵称<input name="nickname" maxlength="16" placeholder="在社区里显示的名字"></label>
      <label>密码<input type="password" name="password" autocomplete="current-password" required placeholder="至少 6 位"></label>
      <div><button class="btn primary" id="auth-btn">登录</button></div>
      <p class="muted">第一个注册的账号自动成为管理员（可审核活动、置顶帖子）。</p>
    </form>`);
  const form = $('#auth-form');
  panelBody().querySelectorAll('button[data-mode]').forEach((b) => b.onclick = () => {
    form.dataset.mode = b.dataset.mode;
    panelBody().querySelectorAll('button[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    form.querySelector('.reg').classList.toggle('hidden', b.dataset.mode !== 'register');
    $('#auth-btn').textContent = b.dataset.mode === 'register' ? '注册' : '登录';
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    try {
      const r = await api('/api/' + form.dataset.mode, { method: 'POST', body: f });
      saveToken(r.token); setUser(r.user); toast('欢迎，' + r.user.nickname); location.hash = '#/me';
    } catch (err) { toast(err.message, true); }
  };
}

const postLinks = (posts, empty) => posts.map((p) => `<a class="card" href="#/post/${p.id}"><span class="tag">${esc(boardName(p.board))}</span> ${esc(p.title)} <span class="muted">· ${timeAgo(p.created_at)}</span></a>`).join('') || `<p class="muted">${empty}</p>`;

export async function me(_q, rerender) {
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
        <label>头像颜色<input type="color" name="color" value="${esc(u.color)}" style="height:40px;padding:2px"></label>
      </div>
      <label>个人简介<input name="bio" value="${esc(u.bio)}" maxlength="120" placeholder="学院 / 年级 / 兴趣…"></label>
      <div class="row"><button class="btn primary">保存资料</button>
        <a class="btn" href="#/event-new?mine=1">我的活动</a>
        ${u.is_admin ? '<a class="btn" href="#/review">🛡️ 审核后台</a>' : ''}
        <button class="btn danger" type="button" id="logout">退出登录</button></div>
    </form>
    <h3 style="margin-top:20px">我的帖子 (${posts.length})</h3>
    ${postLinks(posts, '还没有发过帖子。')}
  `);
  $('#profile').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); setUser(r.user); toast('已保存'); rerender(); }
    catch (err) { toast(err.message, true); }
  };
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); saveToken(null); setUser(null); toast('已退出'); closePanel(); };
}

export async function userPage(id) {
  const { user, posts } = await api('/api/users/' + id);
  openPanel('👤 ' + user.nickname, `
    <div class="row" style="margin-bottom:14px">${avatar(user.nickname, user.color, 'lg')}
      <div><b style="font-size:18px">${esc(user.nickname)}</b><div class="muted">${esc(user.bio || '这个同学很神秘，什么都没写。')}</div></div></div>
    <h3>TA 的帖子</h3>
    ${postLinks(posts, '暂无。')}
  `);
}
