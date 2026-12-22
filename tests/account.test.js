import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccount, mergeSchools, takeLoginResult } from '../src/app/account.js';
import { PRESETS, encodeAvatar } from '../src/app/character/avatar.js';

const [HAI, LAN, ZHOU] = PRESETS.map(encodeAvatar);
const s = (id, at) => ({ id, name: id, city: '', country: '', at });

/** 一台设备加一个假的接口。cloud 是接口里存的数据，null 表示没登录 */
function setup({ avatar = null, recent = [], cloud = null, saved = {} } = {}) {
  const t = { avatar, recent, cloud, down: false, calls: [], store: new Map(Object.entries(saved)) };
  const storage = {
    getItem: (k) => t.store.get(k) ?? null,
    setItem: (k, v) => t.store.set(k, v),
    removeItem: (k) => t.store.delete(k),
  };
  const local = {
    avatarCode: async () => t.avatar,
    setAvatarCode: async (c) => {
      t.avatar = c;
    },
    clearAvatar: async () => {
      t.avatar = null;
    },
    getRecent: async () => t.recent,
    putRecent: async (l) => {
      t.recent = l;
    },
  };
  const answer = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
  const fetchImpl = async (url, { method, body, credentials }) => {
    const path = url.replace('https://api', '');
    t.calls.push(`${method} ${path}`);
    expect(credentials).toBe('include');
    if (t.down) throw new TypeError('Failed to fetch');
    const data = body && JSON.parse(body);
    if (method === 'GET')
      return answer(
        t.cloud ? { user: { name: 'benson' }, avatar: t.cloud.avatar, schools: t.cloud.schools } : { user: null },
      );
    if (path === '/me/avatar') t.cloud.avatar = data.avatar;
    if (path === '/me/schools') t.cloud.schools = mergeSchools(data, t.cloud.schools).merged;
    if (method === 'DELETE') t.cloud = null;
    if (path === '/auth/email/verify') {
      if (data.code !== '123456') return answer({ error: '验证码不对' }, 400);
      t.cloud = { avatar: ZHOU, schools: [] };
    }
    return answer(
      path === '/me/avatar' || path === '/me/schools' ? null : { ok: true },
      path === '/me/avatar' || path === '/me/schools' ? 204 : 200,
    );
  };
  t.account = createAccount({ api: 'https://api', local, storage, fetchImpl, delay: 5 });
  return t;
}
const IN = { 'account-logged-in': '1' };
const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('without a login', () => {
  it('never calls the server', async () => {
    const t = setup({ avatar: HAI });
    await t.account.start();
    t.account.avatarChanged(PRESETS[1]);
    t.account.schoolVisited(s('a', 1));
    await wait(15);
    expect(t.calls).toEqual([]);
    expect(t.account.state.status).toBe('out');
  });
  it('is off when no server is configured', async () => {
    const account = createAccount({
      api: '',
      local: {},
      storage: { getItem: () => '1' },
      fetchImpl: () => {
        throw new Error('不该请求');
      },
    });
    await account.start({ fresh: true });
    expect(account.state.status).toBe('off');
  });
});

describe('first login', () => {
  it('uploads what this device already has', async () => {
    const t = setup({ avatar: LAN, recent: [s('ouc-west', 5)], cloud: { avatar: null, schools: [] } });
    await t.account.start({ fresh: true });
    expect(t.cloud).toEqual({ avatar: LAN, schools: [s('ouc-west', 5)] });
    expect(t.account.state).toMatchObject({ status: 'in', name: 'benson', replaced: null });
  });
  it('brings the character and schools to a new device', async () => {
    const t = setup({ cloud: { avatar: ZHOU, schools: [s('a', 9)] } });
    await t.account.start({ fresh: true });
    expect(t.avatar).toBe(ZHOU);
    expect(t.recent).toEqual([s('a', 9)]);
    expect(t.account.state.replaced).toBeNull();
    expect(t.calls).toEqual(['GET /me']);
  });
  it('prefers the cloud character but can take the local one back', async () => {
    const t = setup({ avatar: LAN, cloud: { avatar: ZHOU, schools: [] } });
    await t.account.start({ fresh: true });
    expect(t.avatar).toBe(ZHOU);
    expect(t.account.state.replaced).toBe(LAN);
    await t.account.restoreReplaced();
    expect([t.avatar, t.cloud.avatar, t.account.state.replaced]).toEqual([LAN, LAN, null]);
  });
});

describe('email login', () => {
  it('syncs right after the right code, and shows the reason for a wrong one', async () => {
    const t = setup();
    await t.account.sendCode('a@qq.com');
    await expect(t.account.loginWithCode('a@qq.com', '000000')).rejects.toThrow('验证码不对');
    expect(t.account.state.status).toBe('out');
    await t.account.loginWithCode('a@qq.com', '123456');
    expect([t.account.state.status, t.avatar]).toEqual(['in', ZHOU]);
  });
});

describe('while logged in', () => {
  it('saves only the last of many quick changes', async () => {
    const t = setup({ cloud: { avatar: HAI, schools: [] }, saved: IN });
    await t.account.start();
    for (const p of PRESETS) t.account.avatarChanged(p);
    t.account.avatarChanged(PRESETS[2]);
    await wait(20);
    expect(t.calls.filter((c) => c === 'PUT /me/avatar')).toHaveLength(1);
    expect(t.cloud.avatar).toBe(ZHOU);
    expect(t.store.has('account-avatar-unsaved')).toBe(false);
  });
  it('sends a change made offline the next time, instead of losing it to the old cloud copy', async () => {
    const t = setup({ avatar: HAI, cloud: { avatar: HAI, schools: [] }, saved: IN });
    t.down = true;
    await t.account.start();
    expect(t.account.state.status).toBe('offline');
    t.avatar = LAN; // 捏脸面板自己存在本地
    t.account.avatarChanged(PRESETS[1]);
    t.down = false;
    await t.account.start();
    expect([t.avatar, t.cloud.avatar]).toEqual([LAN, LAN]);
    expect(t.store.has('account-avatar-unsaved')).toBe(false);
  });
  it('takes over a change made on another device', async () => {
    const t = setup({ avatar: HAI, cloud: { avatar: LAN, schools: [] }, saved: IN });
    await t.account.start();
    expect(t.avatar).toBe(LAN);
    expect(t.account.state.replaced).toBeNull();
  });
  it('forgets the login when it has expired, and keeps the local data', async () => {
    const t = setup({ avatar: LAN, recent: [s('a', 1)], saved: IN });
    await t.account.start();
    expect(t.account.state.status).toBe('out');
    expect(t.store.size).toBe(0);
    expect([t.avatar, t.recent.length]).toEqual([LAN, 1]);
  });
});

describe('leaving', () => {
  it('logs out: saves the last change first, then clears this device', async () => {
    const t = setup({ avatar: HAI, recent: [s('a', 1)], cloud: { avatar: HAI, schools: [s('a', 1)] }, saved: IN });
    await t.account.start();
    t.avatar = LAN;
    t.account.avatarChanged(PRESETS[1]);
    await t.account.logout();
    expect(t.cloud).toEqual({ avatar: LAN, schools: [s('a', 1)] });
    expect([t.avatar, t.recent, t.store.size, t.account.state.status]).toEqual([null, [], 0, 'out']);
  });
  it('does not clear anything when logging out failed', async () => {
    const t = setup({ avatar: HAI, cloud: { avatar: HAI, schools: [] }, saved: IN });
    await t.account.start();
    t.down = true;
    await expect(t.account.logout()).rejects.toThrow();
    expect([t.avatar, t.account.state.status]).toEqual([HAI, 'in']);
  });
  it('deletes the account and keeps this device as it was', async () => {
    const t = setup({ avatar: HAI, cloud: { avatar: HAI, schools: [] }, saved: IN });
    await t.account.start();
    await t.account.remove();
    expect([t.cloud, t.avatar, t.account.state.status]).toEqual([null, HAI, 'out']);
  });
});

describe('helpers', () => {
  it('merges schools: newest visit wins, uploads only what the cloud lacks', () => {
    const { merged, upload } = mergeSchools(
      [s('a', 5), s('b', 2), s('c', 3)],
      [s('a', 1), s('b', 4), s('c', 3), s('d', 9)],
    );
    expect(merged.map((x) => [x.id, x.at])).toEqual([
      ['d', 9],
      ['a', 5],
      ['b', 4],
      ['c', 3],
    ]);
    expect(upload.map((x) => x.id)).toEqual(['a']);
  });
  it('reads the login result once and cleans the address', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('history', { replaceState });
    vi.stubGlobal('location', { href: 'https://gtaschool.tech/?login=ok&style=voxel' });
    expect(takeLoginResult()).toBe('ok');
    expect(String(replaceState.mock.calls[0][2])).toBe('https://gtaschool.tech/?style=voxel');
    vi.stubGlobal('location', { href: 'https://gtaschool.tech/' });
    expect(takeLoginResult()).toBeNull();
  });
});
