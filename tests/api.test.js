import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SCHOOLS, handle } from '../api/core.js';

// Vite 还不认识 node:sqlite 这个内置模块，直接 import 会报错
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const SITE = 'https://gtaschool.tech', API = 'https://api.gtaschool.tech';

/** 用 Node 自带的 SQLite 冒充 D1：SQL 是真的在跑，表也是用真正的迁移文件建的 */
function memoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../api/migrations/0001_init.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => sqlite.prepare(sql).run(...args)
  });
  return {
    sqlite, prepare,
    async batch(list) {
      sqlite.exec('BEGIN');
      try { for (const s of list) await s.run(); sqlite.exec('COMMIT'); } catch (err) { sqlite.exec('ROLLBACK'); throw err; }
    },
    count: (table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
  };
}

let env, github;
beforeEach(() => {
  env = { DB: memoryD1(), SITE, API, GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'shh' };
  github = { user: { id: 7, login: 'benson' }, token: { access_token: 'gho_x' }, calls: [] };
});
const fakeGithub = async (url, init) => {
  github.calls.push([String(url), init]);
  return new Response(JSON.stringify(String(url).includes('access_token') ? github.token : github.user), { status: github.status ?? 200 });
};

/** 一个浏览器：记得住 Cookie。origin 默认是自己的网站 */
function browser() {
  const jar = new Map();
  return {
    jar,
    async call(method, path, body, { origin = SITE } = {}) {
      const headers = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      if (origin) headers.Origin = origin;
      const res = await handle(new Request(API + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env, fakeGithub);
      for (const line of res.headers.getSetCookie()) {
        const [, k, v, attrs] = /^([^=]+)=([^;]*); (.*)$/.exec(line);
        expect(attrs).toMatch(/^Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
        if (attrs.endsWith('Max-Age=0')) jar.delete(k); else jar.set(k, v);
      }
      return res;
    },
    async login() {
      const go = new URL((await this.call('GET', '/auth/github')).headers.get('Location'));
      return this.call('GET', `/auth/github/callback?code=abc&state=${go.searchParams.get('state')}`, undefined, { origin: null });
    },
    me() { return this.call('GET', '/me').then((r) => r.json()); }
  };
}
const school = (id, at, more) => ({ id, name: `学校 ${id}`, city: '青岛', country: '中国', at, ...more });

describe('GitHub login', () => {
  it('asks for no permissions and protects the round trip with state and PKCE', async () => {
    const b = browser();
    const go = new URL((await b.call('GET', '/auth/github')).headers.get('Location'));
    expect(go.origin + go.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(go.searchParams.get('redirect_uri')).toBe(`${API}/auth/github/callback`);
    expect(go.searchParams.has('scope')).toBe(false);
    expect(go.searchParams.get('code_challenge_method')).toBe('S256');
    expect(go.search).not.toContain('shh');

    const back = await b.call('GET', `/auth/github/callback?code=abc&state=${go.searchParams.get('state')}`);
    expect(back.headers.get('Location')).toBe(`${SITE}/?login=ok`);
    const sent = new URLSearchParams(github.calls[0][1].body);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.get('code_verifier')));
    expect(Buffer.from(digest).toString('base64url')).toBe(go.searchParams.get('code_challenge'));
    expect(await b.me()).toEqual({ user: { name: 'benson' }, avatar: null, schools: [] });
  });
  it('recognises the same person on another device, even after a rename', async () => {
    const a = browser(), b = browser();
    await a.login();
    github.user = { id: 7, login: 'benson-new' };
    await b.login();
    expect(env.DB.count('users')).toBe(1);
    expect((await a.me()).user.name).toBe('benson-new');
    github.user = { id: 8, login: 'someone' };
    await browser().login();
    expect(env.DB.count('users')).toBe(2);
  });
  it('refuses a login that this browser did not start', async () => {
    const res = await browser().call('GET', '/auth/github/callback?code=abc&state=guess');
    expect(res.headers.get('Location')).toBe(`${SITE}/?login=failed`);
    const b = browser();
    await b.call('GET', '/auth/github');
    expect((await b.call('GET', '/auth/github/callback?code=abc&state=')).headers.get('Location')).toBe(`${SITE}/?login=failed`);
    expect(github.calls).toHaveLength(0);
    expect(env.DB.count('users')).toBe(0);
  });
  it('goes back to the site when cancelled, broken or not configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await browser().call('GET', '/auth/github/callback?error=access_denied&state=x')).headers.get('Location')).toBe(`${SITE}/?login=cancelled`);
    github.token = { error: 'bad_verification_code' };
    expect((await browser().login()).headers.get('Location')).toBe(`${SITE}/?login=failed`);
    github.status = 503;
    expect((await browser().login()).headers.get('Location')).toBe(`${SITE}/?login=failed`);
    env.GITHUB_CLIENT_SECRET = undefined;
    expect((await browser().call('GET', '/auth/github')).headers.get('Location')).toBe(`${SITE}/?login=failed`);
    expect(env.DB.count('sessions')).toBe(0);
  });
  it('never stores the session token itself, and forgets it on logout or expiry', async () => {
    const b = browser();
    await b.login();
    const token = b.jar.get('__Host-session');
    expect(env.DB.sqlite.prepare('SELECT token_hash FROM sessions').get().token_hash).not.toBe(token);
    await b.call('POST', '/auth/logout');
    expect(b.jar.size).toBe(0);
    b.jar.set('__Host-session', token); // 退出前被偷走的 Cookie
    expect(await b.me()).toEqual({ user: null });

    await b.login();
    env.DB.sqlite.exec('UPDATE sessions SET expires_at = 1');
    expect(await b.me()).toEqual({ user: null });
    await browser().login(); // 有人登录时清掉过期的
    expect(env.DB.count('sessions')).toBe(1);
  });
  it('renews the cookie on every visit and the stored expiry when half used', async () => {
    const b = browser();
    await b.login();
    const expiry = () => env.DB.sqlite.prepare('SELECT expires_at FROM sessions').get().expires_at;
    const full = expiry();
    expect((await b.call('GET', '/me')).headers.getSetCookie()[0]).toContain('__Host-session=');
    expect(expiry()).toBe(full);
    env.DB.sqlite.exec('UPDATE sessions SET expires_at = expires_at - 100 * 86400');
    await b.me();
    expect(expiry()).toBeGreaterThanOrEqual(full);
  });
});

describe('cloud save', () => {
  it('keeps the character and schools for the next device', async () => {
    const a = browser(), b = browser();
    await a.login();
    expect((await a.call('PUT', '/me/avatar', { avatar: 'QAEAAIICHX' })).status).toBe(204);
    expect((await a.call('POST', '/me/schools', [school('ouc-west', 1000), school('r7469216', 2000)])).status).toBe(204);
    await a.call('POST', '/me/schools', [school('ouc-west', 3000), school('r7469216', 1500, { name: '旧名字' })]);
    await b.login();
    expect(await b.me()).toEqual({ user: { name: 'benson' }, avatar: 'QAEAAIICHX', schools: [school('ouc-west', 3000), school('r7469216', 2000)] });
  });
  it('shows nobody the data of others', async () => {
    const a = browser(), b = browser();
    await a.login();
    await a.call('PUT', '/me/avatar', { avatar: 'QAEAAIICHX' });
    github.user = { id: 8, login: 'someone' };
    await b.login();
    await b.call('POST', '/me/schools', [school('ouc-west', 1000)]);
    expect(await b.me()).toMatchObject({ avatar: null });
    expect((await a.me()).schools).toEqual([]);
  });
  it(`keeps the latest ${MAX_SCHOOLS} schools and does not trust the clock of the device`, async () => {
    const b = browser();
    await b.login();
    await b.call('POST', '/me/schools', Array.from({ length: MAX_SCHOOLS }, (_, i) => school(`r${i}`, i + 1)));
    await b.call('POST', '/me/schools', [school('new', Date.now() * 2)]);
    const { schools } = await b.me();
    expect(schools).toHaveLength(MAX_SCHOOLS);
    expect(schools[0].id).toBe('new');
    expect(schools[0].at).toBeLessThanOrEqual(Date.now());
    expect(schools.some((s) => s.id === 'r0')).toBe(false);
  });
  it('rejects bad input without saving any of it', async () => {
    const b = browser();
    await b.login();
    for (const body of ['not json', '{}', { avatar: 5 }, { avatar: 1234567890 }, {}, { avatar: '<script>alert(1)</script>' }, 'null']) expect((await b.call('PUT', '/me/avatar', body)).status).toBe(400);
    for (const body of ['not json', {}, [], [school('../x', 1)], [school(undefined, 1)], [school('ok', 1), school('ok2', 'now')], [school('ok', 1, { name: ' ' })], [null], 'x'.repeat(30_000)]) {
      expect((await b.call('POST', '/me/schools', body)).status).toBe(400);
    }
    expect(await b.me()).toMatchObject({ avatar: null, schools: [] });
  });
  it('deletes everything about a person, and only that person', async () => {
    const a = browser(), b = browser();
    await a.login();
    await a.call('POST', '/me/schools', [school('ouc-west', 1)]);
    github.user = { id: 8, login: 'someone' };
    await b.login();
    await b.call('POST', '/me/schools', [school('ouc-west', 1)]);
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    for (const table of ['users', 'identities', 'sessions', 'visits']) expect(env.DB.count(table), table).toBe(1);
    expect(await a.me()).toEqual({ user: null });
    expect((await b.me()).schools).toHaveLength(1);
  });
});

describe('who may call', () => {
  it('needs a login to write', async () => {
    const b = browser();
    for (const [m, p, body] of [['PUT', '/me/avatar', { avatar: 'QAEAAIICHX' }], ['POST', '/me/schools', [school('a', 1)]], ['DELETE', '/me']]) {
      expect((await b.call(m, p, body)).status).toBe(401);
    }
  });
  it('lets only its own site read answers or change anything', async () => {
    const b = browser();
    await b.login();
    for (const origin of ['https://evil.example', 'https://gtaschool.tech.evil.example', 'null', null]) {
      expect((await b.call('DELETE', '/me', undefined, { origin })).status).toBe(403);
      expect((await b.call('GET', '/me', undefined, { origin })).headers.has('Access-Control-Allow-Origin')).toBe(false);
    }
    const res = await b.call('GET', '/me');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect((await b.call('OPTIONS', '/me/avatar')).headers.get('Access-Control-Allow-Methods')).toContain('PUT');
  });
  it('slows down someone who saves too often', async () => {
    const b = browser();
    await b.login();
    env.WRITE_LIMITER = { limit: vi.fn(async () => ({ success: false })) };
    expect((await b.call('PUT', '/me/avatar', { avatar: 'QAEAAIICHX' })).status).toBe(429);
  });
  it('reports setup problems on /health and hides details of failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = browser();
    expect(await (await b.call('GET', '/health')).json()).toEqual({ ok: true, db: true, github: true });
    env.GITHUB_CLIENT_ID = undefined;
    env.DB.sqlite.exec('DROP TABLE visits; DROP TABLE sessions; DROP TABLE identities; DROP TABLE users');
    expect(await (await b.call('GET', '/health')).json()).toEqual({ ok: false, db: false, github: false });
    b.jar.set('__Host-session', 'x');
    const res = await b.call('GET', '/me');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/sessions|SQL/i);
    expect((await b.call('GET', '/nothing')).status).toBe(404);
  });
});
