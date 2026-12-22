// 账号接口：登录后把角色和去过的学校存在云端（Cloudflare Worker + D1）。登录在 auth.js 和 email.js。
import { currentUser, finishGithub, forgetCookie, logout, renewSession, startGithub, writer } from './auth.js';
import { sendCode, verifyCode } from './email.js';
import { deleteFriend, getFriends, getMessages, postMessage, putFriend, putRead } from './friends.js';
import { HttpError, json, noContent, readJson } from './http.js';
import { joinInbox } from './inbox.js';
import { joinRoom } from './room.js';

/** 每个人最多记多少所学校，超过就丢掉最早的。和前端的 MAX_RECENT 一致 */
export const MAX_SCHOOLS = 50;

const ROUTES = {
  'GET /health': (request, env) => health(env),
  'GET /auth/github': (request, env) => startGithub(env),
  'GET /auth/github/callback': (request, env, fetchImpl) => finishGithub(request, env, fetchImpl),
  'POST /auth/email': sendCode,
  'POST /auth/email/verify': verifyCode,
  'POST /auth/logout': (request, env) => logout(request, env.DB),
  'GET /me': getMe,
  'PUT /me/avatar': putAvatar,
  'PUT /me/nickname': putNickname,
  'POST /me/schools': postSchools,
  'DELETE /me': deleteMe,
  'GET /inbox': joinInbox,
  'GET /friends': getFriends,
};
/** 地址里带编号的。编号作为第三个参数传给处理函数 */
const ID_ROUTES = [
  [/^GET \/rooms\/([nwr]\d{1,15})$/, joinRoom],
  [/^PUT \/friends\/([0-9a-f-]{36})$/, putFriend],
  [/^DELETE \/friends\/([0-9a-f-]{36})$/, deleteFriend],
  [/^GET \/friends\/([0-9a-f-]{36})\/messages$/, getMessages],
  [/^POST \/friends\/([0-9a-f-]{36})\/messages$/, postMessage],
  [/^PUT \/friends\/([0-9a-f-]{36})\/read$/, putRead],
];

/**
 * @param {Request} request
 * @param {{DB:D1Database, SITE:string, API:string, GITHUB_CLIENT_ID?:string, GITHUB_CLIENT_SECRET?:string, EMAIL_KEY?:string, RESEND_API_KEY?:string, MAIL_FROM?:string, WRITE_LIMITER?:RateLimit, ROOMS?:DurableObjectNamespace, INBOXES?:DurableObjectNamespace, ADMIN_GITHUB_IDS?:string}} env
 * @param {typeof fetch} [fetchImpl]
 */
export async function handle(request, env, fetchImpl = fetch) {
  const res = await route(request, env, fetchImpl).catch((err) => {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(request.method, new URL(request.url).pathname, err);
    return json({ error: '服务器出错了，请稍后再试' }, 500);
  });
  if (res.status === 101) return res; // 聊天室的连接，响应头不能再改
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Vary', 'Origin');
  // 只有自己的网站能带着登录状态来读结果
  if (request.headers.get('Origin') === env.SITE) {
    res.headers.set('Access-Control-Allow-Origin', env.SITE);
    res.headers.set('Access-Control-Allow-Credentials', 'true');
  }
  return res;
}

async function route(request, env, fetchImpl) {
  const { pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') {
    const res = noContent();
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
    res.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    res.headers.set('Access-Control-Max-Age', '86400');
    return res;
  }
  // 会改数据的请求必须来自自己的网站（Cookie 的 SameSite 之外再加一道）
  if (request.method !== 'GET' && request.headers.get('Origin') !== env.SITE)
    throw new HttpError(403, '这个接口只给 gtaschool.tech 使用');
  const what = `${request.method} ${pathname}`;
  for (const [pattern, run] of ID_ROUTES) {
    const m = pattern.exec(what);
    if (m) return run(request, env, m[1]);
  }
  const run = ROUTES[what];
  if (!run) throw new HttpError(404, '没有这个接口');
  return run(request, env, fetchImpl);
}

/** 部署后自查：数据库建好没有，两种登录的密钥填了没有，聊天室开通没有 */
async function health(env) {
  const db = await env.DB.prepare('SELECT 1 FROM users, email_codes, chat_reports, direct_messages LIMIT 1')
    .first()
    .then(
      () => true,
      () => false,
    );
  const github = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
  const email = Boolean(env.EMAIL_KEY && env.RESEND_API_KEY && env.MAIL_FROM);
  const chat = Boolean(env.ROOMS && env.INBOXES);
  return json({ ok: db && github && email && chat, db, github, email, chat });
}

/** 没登录不算错误，返回 { user: null }，免得浏览器控制台里一片红 */
async function getMe(request, env) {
  const user = await currentUser(request, env.DB);
  if (!user) return json({ user: null });
  const { results } = await env.DB.prepare(
    'SELECT school_id AS id, name, city, country, visited_at AS at FROM visits WHERE user_id = ? ORDER BY visited_at DESC',
  )
    .bind(user.id)
    .all();
  const res = json({ user: { name: user.name, nickname: user.nickname }, avatar: user.avatar, schools: results });
  await renewSession(res, env.DB, user.session);
  return res;
}

async function putAvatar(request, env) {
  const user = await writer(request, env);
  const { avatar } = (await readJson(request)) ?? {};
  // 不认识的选项由前端换成默认值，这里只保证是一小段安全的字符
  if (typeof avatar !== 'string' || !/^[\w-]{10,40}$/.test(avatar)) throw new HttpError(400, '角色格式不对');
  await env.DB.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(avatar, user.id).run();
  return noContent();
}

/** 昵称最多多少个字 */
const MAX_NICKNAME = 16;

/** 起昵称或改昵称。不能和别人重名 */
async function putNickname(request, env) {
  const user = await writer(request, env);
  const { nickname } = (await readJson(request)) ?? {};
  // NFKC：全角字母等写法统一成一种；\p{C} 是看不见的字符，留着就能做出看起来一样的名字
  const name =
    typeof nickname === 'string' ? nickname.normalize('NFKC').replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim() : '';
  if (!name || [...name].length > MAX_NICKNAME) throw new HttpError(400, `昵称要有 1 到 ${MAX_NICKNAME} 个字`);
  const taken = await env.DB.prepare('SELECT 1 FROM users WHERE nickname = ? COLLATE NOCASE AND id <> ?')
    .bind(name, user.id)
    .first();
  if (taken) throw new HttpError(409, '这个昵称有人用了，换一个吧');
  await env.DB.prepare('UPDATE users SET nickname = ? WHERE id = ?').bind(name, user.id).run();
  return json({ nickname: name });
}

async function postSchools(request, env) {
  const user = await writer(request, env);
  const list = await readJson(request);
  if (!Array.isArray(list) || !list.length || list.length > MAX_SCHOOLS) throw new HttpError(400, '学校列表格式不对');
  const save = env.DB
    .prepare(`INSERT INTO visits (user_id, school_id, name, city, country, visited_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, school_id) DO UPDATE SET name = excluded.name, city = excluded.city, country = excluded.country, visited_at = excluded.visited_at
    WHERE excluded.visited_at > visits.visited_at`);
  await env.DB.batch([
    ...list.map(readSchool).map((s) => save.bind(user.id, s.id, s.name, s.city, s.country, s.at)),
    env.DB.prepare(
      'DELETE FROM visits WHERE user_id = ? AND school_id NOT IN (SELECT school_id FROM visits WHERE user_id = ? ORDER BY visited_at DESC LIMIT ?)',
    ).bind(user.id, user.id, MAX_SCHOOLS),
  ]);
  return noContent();
}

function readSchool(s) {
  const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
  const id = text(s?.id),
    name = text(s?.name);
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || !name || !Number.isFinite(s.at))
    throw new HttpError(400, '学校列表格式不对');
  return { id, name, city: text(s.city), country: text(s.country), at: Math.min(Math.round(s.at), Date.now()) }; // 设备时钟快了也不会永远排第一
}

/** 删除账号：其他表里的数据跟着一起删（ON DELETE CASCADE），包括聊天室里说过的话、好友和私聊 */
async function deleteMe(request, env) {
  const user = await writer(request, env);
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  return forgetCookie(json({ ok: true }));
}
