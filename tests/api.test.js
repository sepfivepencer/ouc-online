import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SCHOOLS, handle } from '../api/core.js';
import { DAILY, readEmail } from '../api/email.js';
import { memoryD1 } from './helpers/memoryD1.js';

const SITE = 'https://gtaschool.tech',
  API = 'https://api.gtaschool.tech';

let env, github, mails;
beforeEach(() => {
  env = {
    DB: memoryD1(),
    SITE,
    API,
    GITHUB_CLIENT_ID: 'cid',
    GITHUB_CLIENT_SECRET: 'shh',
    EMAIL_KEY: 'pepper',
    RESEND_API_KEY: 're_x',
    MAIL_FROM: 'Site <login@mail.gtaschool.tech>',
    ROOMS: {},
    INBOXES: {},
  };
  mails = [];
  github = { user: { id: 7, login: 'benson' }, token: { access_token: 'gho_x' }, calls: [] };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const fakeServices = async (url, init) => {
  if (url === 'https://api.resend.com/emails') {
    if (mails.broken) return new Response('{"name":"daily_quota_exceeded"}', { status: 429 });
    mails.push(JSON.parse(init.body));
    return new Response('{"id":"1"}');
  }
  github.calls.push([String(url), init]);
  return new Response(JSON.stringify(String(url).includes('access_token') ? github.token : github.user), {
    status: github.status ?? 200,
  });
};

/** 一个浏览器：记得住 Cookie。origin 默认是自己的网站 */
function browser(ip = '1.2.3.4') {
  const jar = new Map();
  return {
    jar,
    async call(method, path, body, { origin = SITE } = {}) {
      const headers = { 'CF-Connecting-IP': ip, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      if (origin) headers.Origin = origin;
      const res = await handle(
        new Request(API + path, {
          method,
          headers,
          body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        }),
        env,
        fakeServices,
      );
      for (const line of res.headers.getSetCookie()) {
        const [, k, v, attrs] = /^([^=]+)=([^;]*); (.*)$/.exec(line);
        expect(attrs).toMatch(/^Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
        if (attrs.endsWith('Max-Age=0')) jar.delete(k);
        else jar.set(k, v);
      }
      return res;
    },
    async login() {
      const go = new URL((await this.call('GET', '/auth/github')).headers.get('Location'));
      return this.call('GET', `/auth/github/callback?code=abc&state=${go.searchParams.get('state')}`, undefined, {
        origin: null,
      });
    },
    me() {
      return this.call('GET', '/me').then((r) => r.json());
    },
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
    expect(await b.me()).toEqual({ user: { name: 'benson', nickname: null }, avatar: null, schools: [] });
  });
  it('recognises the same person on another device, even after a rename', async () => {
    const a = browser(),
      b = browser();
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
    expect((await b.call('GET', '/auth/github/callback?code=abc&state=')).headers.get('Location')).toBe(
      `${SITE}/?login=failed`,
    );
    expect(github.calls).toHaveLength(0);
    expect(env.DB.count('users')).toBe(0);
  });
  it('goes back to the site when cancelled, broken or not configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      (await browser().call('GET', '/auth/github/callback?error=access_denied&state=x')).headers.get('Location'),
    ).toBe(`${SITE}/?login=cancelled`);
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

describe('email login', () => {
  const ask = (b, email) => b.call('POST', '/auth/email', { email });
  const answer = (b, email, code) => b.call('POST', '/auth/email/verify', { email, code });
  const lastCode = () => /\d{6}/.exec(mails.at(-1).text)[0];
  const wrong = () => String((Number(lastCode()) + 1) % 1_000_000).padStart(6, '0');
  const at = (seconds) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 22) + seconds * 1000);
  };

  it('mails a code and logs the same address into the same account on any device', async () => {
    at(0);
    const a = browser(),
      b = browser();
    expect((await ask(a, ' Someone@QQ.com ')).status).toBe(200);
    expect(mails[0]).toMatchObject({ from: env.MAIL_FROM, to: ['someone@qq.com'] });
    expect(a.jar.size).toBe(0);
    expect((await answer(a, 'someone@qq.com', ` ${lastCode()} `)).status).toBe(200);
    await a.call('PUT', '/me/avatar', { avatar: 'QAEAAIICHX' });
    at(61);
    await ask(b, 'someone@qq.com');
    await answer(b, 'SOMEONE@qq.com', lastCode());
    expect(await b.me()).toMatchObject({ user: { name: expect.stringMatching(/^同学 \d{4}$/) }, avatar: 'QAEAAIICHX' });
    expect(env.DB.count('users')).toBe(1);
  });
  it('stores neither the address, the IP nor the code', async () => {
    const a = browser('9.8.7.6');
    await ask(a, 'someone@qq.com');
    const code = lastCode();
    await answer(a, 'someone@qq.com', code);
    const dump = JSON.stringify(
      ['users', 'identities', 'sessions', 'email_codes'].map((t) => env.DB.sqlite.prepare(`SELECT * FROM ${t}`).all()),
    );
    for (const secret of ['someone', 'qq.com', '9.8.7.6', `"${code}"`]) expect(dump).not.toContain(secret);
  });
  it('allows five guesses, ten minutes and a single use', async () => {
    at(0);
    const a = browser();
    await ask(a, 'a@qq.com');
    for (let i = 0; i < 5; i++) expect((await answer(a, 'a@qq.com', wrong())).status).toBe(400);
    expect((await answer(a, 'a@qq.com', lastCode())).status).toBe(400);

    at(61);
    await ask(a, 'a@qq.com');
    expect((await answer(a, 'b@qq.com', lastCode())).status).toBe(400); // 别人的邮箱不能用我的验证码
    at(61 + 601);
    expect((await answer(a, 'a@qq.com', lastCode())).status).toBe(400);

    at(700);
    await ask(a, 'a@qq.com');
    expect((await answer(a, 'a@qq.com', lastCode())).status).toBe(200);
    expect((await answer(a, 'a@qq.com', lastCode())).status).toBe(400);
    expect((await answer(a, 'a@qq.com', '')).status).toBe(400);
    expect(env.DB.count('sessions')).toBe(1);
  });
  it('cannot be used to flood a mailbox or burn the daily quota', async () => {
    at(0);
    expect((await ask(browser(), 'a@qq.com')).status).toBe(200);
    at(30);
    const soon = await ask(browser(), 'a@qq.com');
    expect([soon.status, (await soon.json()).error]).toEqual([429, '刚刚发过了，请等 30 秒再试']);
    for (let i = 1; i < 8; i++) {
      at(i * 100);
      await ask(browser(`1.1.1.${i}`), 'a@qq.com');
    }
    expect(mails).toHaveLength(DAILY.email);

    for (let i = 0; i < 40; i++) await ask(browser('5.5.5.5'), `u${i}@qq.com`);
    expect(mails).toHaveLength(DAILY.email + DAILY.ip);
    for (let i = 0; i < 100; i++) await ask(browser(`6.6.6.${i}`), `v${i}@qq.com`);
    expect(mails).toHaveLength(DAILY.all);
    at(86400 + 1000); // 第二天恢复，旧记录也删了
    expect((await ask(browser(), 'a@qq.com')).status).toBe(200);
    expect(env.DB.count('email_codes')).toBe(1);
  });
  it('does not count a mail that could not be sent, and says so when not set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mails.broken = true;
    const res = await ask(browser(), 'a@qq.com');
    expect([res.status, await res.text()]).toEqual([502, expect.not.stringContaining('quota')]);
    expect(env.DB.count('email_codes')).toBe(0);
    env.RESEND_API_KEY = undefined;
    expect((await ask(browser(), 'a@qq.com')).status).toBe(503);
  });
  it('accepts normal addresses only', () => {
    expect(readEmail(' Zhang.San+x@stu.ouc.edu.cn ')).toBe('zhang.san+x@stu.ouc.edu.cn');
    for (const bad of [
      '',
      'a',
      'a@b',
      'a@b.',
      'a@qq.com,b@qq.com',
      'a <a@qq.com>',
      'a@qq.com\nBcc: b@qq.com',
      `${'a'.repeat(65)}@qq.com`,
      null,
      ['a@qq.com'],
      {},
    ])
      expect(() => readEmail(bad), String(bad)).toThrow();
  });
});

describe('cloud save', () => {
  it('keeps the character and schools for the next device', async () => {
    const a = browser(),
      b = browser();
    await a.login();
    expect((await a.call('PUT', '/me/avatar', { avatar: 'QAEAAIICHX' })).status).toBe(204);
    expect((await a.call('POST', '/me/schools', [school('ouc-west', 1000), school('r7469216', 2000)])).status).toBe(
      204,
    );
    await a.call('POST', '/me/schools', [school('ouc-west', 3000), school('r7469216', 1500, { name: '旧名字' })]);
    await b.login();
    expect(await b.me()).toEqual({
      user: { name: 'benson', nickname: null },
      avatar: 'QAEAAIICHX',
      schools: [school('ouc-west', 3000), school('r7469216', 2000)],
    });
  });
  it('shows nobody the data of others', async () => {
    const a = browser(),
      b = browser();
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
    await b.call(
      'POST',
      '/me/schools',
      Array.from({ length: MAX_SCHOOLS }, (_, i) => school(`r${i}`, i + 1)),
    );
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
    for (const body of [
      'not json',
      '{}',
      { avatar: 5 },
      { avatar: 1234567890 },
      {},
      { avatar: '<script>alert(1)</script>' },
      'null',
    ])
      expect((await b.call('PUT', '/me/avatar', body)).status).toBe(400);
    for (const body of [
      'not json',
      {},
      [],
      [school('../x', 1)],
      [school(undefined, 1)],
      [school('ok', 1), school('ok2', 'now')],
      [school('ok', 1, { name: ' ' })],
      [null],
      'x'.repeat(30_000),
    ]) {
      expect((await b.call('POST', '/me/schools', body)).status).toBe(400);
    }
    expect(await b.me()).toMatchObject({ avatar: null, schools: [] });
  });
  it('deletes everything about a person, and only that person', async () => {
    const a = browser(),
      b = browser();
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

describe('nickname', () => {
  const rename = (b, nickname) => b.call('PUT', '/me/nickname', { nickname });
  it('is chosen by the user and tidied up', async () => {
    const b = browser();
    await b.login();
    expect(await (await rename(b, '  小\u200b海   Ｂｅｎ ')).json()).toEqual({ nickname: '小海 Ben' });
    expect((await b.me()).user).toEqual({ name: 'benson', nickname: '小海 Ben' });
    for (const bad of ['', ' \u200b ', '一'.repeat(17), 7, null]) expect((await rename(b, bad)).status).toBe(400);
    expect((await rename(b, '😀'.repeat(16))).status).toBe(200);
  });
  it('cannot be taken by two people', async () => {
    const a = browser(),
      b = browser();
    await a.login();
    github.user = { id: 8, login: 'other' };
    await b.login();
    expect((await rename(a, 'Benson')).status).toBe(200);
    expect((await rename(b, 'benson')).status).toBe(409);
    expect((await rename(a, 'BENSON')).status).toBe(200); // 改自己的大小写可以
  });
});

describe('who may call', () => {
  it('needs a login to write', async () => {
    const b = browser();
    for (const [m, p, body] of [
      ['PUT', '/me/avatar', { avatar: 'QAEAAIICHX' }],
      ['POST', '/me/schools', [school('a', 1)]],
      ['PUT', '/me/nickname', { nickname: '小海' }],
      ['DELETE', '/me'],
    ]) {
      expect((await b.call(m, p, body)).status).toBe(401);
    }
  });
  it('lets only its own site read answers or change anything', async () => {
    const b = browser();
    await b.login();
    for (const origin of ['https://evil.example', 'https://gtaschool.tech.evil.example', 'null', null]) {
      expect((await b.call('DELETE', '/me', undefined, { origin })).status).toBe(403);
      expect((await b.call('GET', '/me', undefined, { origin })).headers.has('Access-Control-Allow-Origin')).toBe(
        false,
      );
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
    expect(await (await b.call('GET', '/health')).json()).toEqual({
      ok: true,
      db: true,
      github: true,
      email: true,
      chat: true,
    });
    env.GITHUB_CLIENT_ID = env.EMAIL_KEY = env.ROOMS = undefined;
    env.DB.sqlite.exec('DROP TABLE visits; DROP TABLE sessions; DROP TABLE identities; DROP TABLE users');
    expect(await (await b.call('GET', '/health')).json()).toEqual({
      ok: false,
      db: false,
      github: false,
      email: false,
      chat: false,
    });
    b.jar.set('__Host-session', 'x');
    const res = await b.call('GET', '/me');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/sessions|SQL/i);
    expect((await b.call('GET', '/nothing')).status).toBe(404);
  });
});
