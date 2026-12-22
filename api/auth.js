// 登录：GitHub OAuth（授权码 + PKCE）和登录状态。邮箱验证码在 email.js。
import { HttpError, cookie, json, randomToken, readCookie, redirect, sha256 } from './http.js';

const DAY = 86400;
/** 登录保持多久（秒）。常来的人会自动续期 */
const SESSION_TTL = 180 * DAY;
/** 从点登录到 GitHub 跳回来最多多久（秒）；GitHub 的授权码也是 10 分钟过期 */
const LOGIN_TTL = 600;

export const now = () => Math.floor(Date.now() / 1000);
export const sessionCookie = (token) => cookie('session', token, SESSION_TTL);
const callbackUrl = (env) => `${env.API}/auth/github/callback`;
/** 回到网站，result 告诉前端登录结果：ok、cancelled、failed */
const backToSite = (env, result) => redirect(`${env.SITE}/?login=${result}`);

/** 第一步：带着随机的 state 跳去 GitHub。state 和 verifier 存在 Cookie 里，回来时核对 */
export async function startGithub(env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return backToSite(env, 'failed');
  const state = randomToken(),
    verifier = randomToken();
  const url = new URL('https://github.com/login/oauth/authorize');
  // 不申请任何 scope：只能看到公开资料，看不到邮箱和仓库
  url.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: callbackUrl(env),
    state,
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
  });
  const res = redirect(url);
  res.headers.append('Set-Cookie', cookie('login', `${state}.${verifier}`, LOGIN_TTL));
  return res;
}

/** 第二步：GitHub 带着一次性的授权码跳回来，拿它换用户是谁，然后登录 */
export async function finishGithub(request, env, fetchImpl) {
  const q = new URL(request.url).searchParams;
  const [state, verifier] = (readCookie(request, 'login') ?? '').split('.');
  let res;
  if (q.get('error') === 'access_denied') res = backToSite(env, 'cancelled');
  // state 对不上：这次登录不是从这个浏览器发起的，可能有人想让你登进他的账号
  else if (!state || q.get('state') !== state || !q.get('code')) res = backToSite(env, 'failed');
  else {
    try {
      const who = await githubUser(env, { code: q.get('code'), verifier }, fetchImpl);
      const userId = await findOrCreateUser(env.DB, 'github', String(who.id), who.login);
      await env.DB.prepare('UPDATE users SET name = ? WHERE id = ? AND name <> ?')
        .bind(who.login, userId, who.login)
        .run(); // 在 GitHub 改了名字
      const token = await createSession(env.DB, userId);
      res = backToSite(env, 'ok');
      res.headers.append('Set-Cookie', sessionCookie(token));
    } catch (err) {
      console.error('GitHub 登录失败', err);
      res = backToSite(env, 'failed');
    }
  }
  res.headers.append('Set-Cookie', cookie('login', '', 0));
  return res;
}

async function githubUser(env, { code, verifier }, fetchImpl) {
  const ask = async (url, init) => {
    const res = await fetchImpl(url, {
      ...init,
      headers: { ...init.headers, Accept: 'application/json', 'User-Agent': 'gtaschool.tech' },
    });
    if (!res.ok) throw new Error(`${new URL(url).host}: HTTP ${res.status}`);
    return res.json();
  };
  const { access_token: token, error } = await ask('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: callbackUrl(env),
      code_verifier: verifier,
    }).toString(),
  });
  if (!token) throw new Error(`GitHub 没有给 token：${error}`); // 授权码过期或用过时，状态码也是 200
  // token 用完就丢，不存
  const user = await ask('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}` } });
  if (!Number.isInteger(user.id) || !user.login) throw new Error('GitHub 返回的用户资料不完整');
  return user;
}

/**
 * 用「登录方式 + 对方的编号」认人，第一次来就建一个用户。编号不会变，GitHub 用户名会，所以不能拿名字认人。
 * @param {string} name 新用户叫什么
 */
export async function findOrCreateUser(db, provider, subject, name) {
  const found = await db
    .prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?')
    .bind(provider, subject)
    .first();
  if (found) return found.user_id;
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').bind(id, name, now()),
    db.prepare('INSERT INTO identities (provider, subject, user_id) VALUES (?, ?, ?)').bind(provider, subject, id),
  ]);
  return id;
}

export async function createSession(db, userId) {
  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()), // 顺便清掉所有人过期的
    db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), userId, now() + SESSION_TTL),
  ]);
  return token;
}

/** 这个请求是谁发的；没登录或登录过期时返回 null */
export async function currentUser(request, db) {
  const token = readCookie(request, 'session');
  if (!token) return null;
  const hash = await sha256(token);
  const row = await db
    .prepare(
      'SELECT u.id, u.name, u.nickname, u.avatar, u.muted_until, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
    )
    .bind(hash, now())
    .first();
  return (
    row && {
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      avatar: row.avatar,
      mutedUntil: row.muted_until,
      session: { token, hash, expiresAt: row.expires_at },
    }
  );
}

/**
 * 要登录才能用的接口：查出是谁，并且限制频率。
 * @param {string} [what] 各种操作分开计数，聊天聊得快不影响保存角色
 */
export async function writer(request, env, what = 'save') {
  const user = await currentUser(request, env.DB);
  if (!user) throw new HttpError(401, '请先登录');
  if (env.WRITE_LIMITER && !(await env.WRITE_LIMITER.limit({ key: `${what}:${user.id}` })).success)
    throw new HttpError(429, '操作得太频繁了，请过一分钟再试');
  return user;
}

/**
 * 续期。每次打开网站都重发 Cookie：接口和网站的服务器不在一处时，Safari 最多只留 7 天，重发就重新计时。
 * 数据库里的过期时间过了一半才改，省写入次数。
 */
export async function renewSession(res, db, { token, hash, expiresAt }) {
  if (expiresAt - now() < SESSION_TTL / 2)
    await db
      .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(now() + SESSION_TTL, hash)
      .run();
  res.headers.append('Set-Cookie', sessionCookie(token));
}

/** 退出：凭证从数据库删掉，偷走 Cookie 也不能再用 */
export async function logout(request, db) {
  const token = readCookie(request, 'session');
  if (token)
    await db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256(token))
      .run();
  return forgetCookie(json({ ok: true }));
}

export function forgetCookie(res) {
  res.headers.append('Set-Cookie', cookie('session', '', 0));
  return res;
}
