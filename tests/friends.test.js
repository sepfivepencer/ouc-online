import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle } from '../api/core.js';
import { KEEP_DIRECT, MAX_FRIENDS } from '../api/friends.js';
import { sha256 } from '../api/http.js';
import { Inbox, joinInbox } from '../api/inbox.js';
import { memoryD1 } from './helpers/memoryD1.js';

const SITE = 'https://gtaschool.tech',
  API = 'https://api.gtaschool.tech';
/** 编号要长得像 UUID；大小顺序故意和建立的顺序不同 */
const HAI = 'cccccccc-0000-4000-8000-000000000000',
  LAN = 'aaaaaaaa-0000-4000-8000-000000000000',
  ZHOU = 'bbbbbbbb-0000-4000-8000-000000000000';

let env, inboxes;
beforeEach(async () => {
  vi.stubGlobal('WebSocketRequestResponsePair', class {});
  inboxes = new Map();
  env = {
    DB: memoryD1(),
    SITE,
    API,
    INBOXES: {
      idFromName: (id) => id,
      get: (id) => ({ fetch: (url, init) => inboxOf(id).fetch(new Request(url, init)) }),
    },
  };
  await user(HAI, '小海');
  await user(LAN, '小蓝');
  await user(ZHOU, '小舟');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function inboxOf(id) {
  if (!inboxes.has(id)) {
    const sockets = [];
    inboxes.set(
      id,
      new Inbox({
        sockets,
        acceptWebSocket: (ws) => sockets.push(ws),
        getWebSockets: () => sockets,
        setWebSocketAutoResponse() {},
      }),
    );
  }
  return inboxes.get(id);
}
/** 这个人开着一个网页，返回收到的东西 */
function online(id) {
  const got = [];
  inboxOf(id).join({ send: (text) => got.push(JSON.parse(text)) });
  got.length = 0; // 不看 hello
  return got;
}
const sql = (text, ...args) =>
  env.DB.prepare(text)
    .bind(...args)
    .run();
async function user(id, nickname) {
  await sql('INSERT INTO users (id, name, nickname, created_at) VALUES (?, ?, ?, 0)', id, `gh-${nickname}`, nickname);
  await sql('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', await sha256(id), id, 9e9);
}
async function call(who, method, path, body) {
  const res = await handle(
    new Request(API + path, {
      method,
      headers: { Origin: SITE, ...(who && { Cookie: `__Host-session=${who}` }) },
      body: body && JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, ...(res.status === 204 ? {} : await res.json()) };
}
const add = (who, other) => call(who, 'PUT', `/friends/${other}`);
const drop = (who, other) => call(who, 'DELETE', `/friends/${other}`);
const list = (who) => call(who, 'GET', '/friends');
const say = (who, other, text) => call(who, 'POST', `/friends/${other}/messages`, { text });
const read = (who, other) => call(who, 'GET', `/friends/${other}/messages`);
async function befriend(x, y) {
  await add(x, y);
  await add(y, x);
}

describe('becoming friends', () => {
  it('takes both sides', async () => {
    const lan = online(LAN);
    expect(await add(HAI, LAN)).toMatchObject({ status: 'asked' });
    expect(lan).toEqual([{ type: 'friends' }]);
    expect(await list(HAI)).toMatchObject({ friends: [], asks: [], asked: [{ id: LAN, name: '小蓝' }] });
    expect(await list(LAN)).toMatchObject({ friends: [], asks: [{ id: HAI, name: '小海' }], asked: [] });
    await add(HAI, LAN); // 自己再点一次不会变成好友
    expect((await list(HAI)).friends).toEqual([]);
    expect(await add(LAN, HAI)).toMatchObject({ status: 'friends' });
    for (const [me, other] of [
      [HAI, { id: LAN, name: '小蓝', unread: 0 }],
      [LAN, { id: HAI, name: '小海', unread: 0 }],
    ])
      expect(await list(me)).toMatchObject({ friends: [other], asks: [], asked: [] });
    expect(env.DB.count('friendships')).toBe(1);
  });
  it('lets the one who asked change their mind', async () => {
    await add(HAI, LAN);
    await drop(HAI, LAN);
    expect((await list(LAN)).asks).toEqual([]);
    expect(await add(LAN, HAI)).toMatchObject({ status: 'asked' });
  });
  it('keeps someone who was refused from asking again, without telling them', async () => {
    await add(HAI, LAN);
    await drop(LAN, HAI);
    const lan = online(LAN);
    expect(await add(HAI, LAN)).toMatchObject({ status: 'asked' });
    await drop(HAI, LAN); // 也不能靠取消来解除
    await add(HAI, LAN);
    expect(lan).toEqual([]);
    expect((await list(LAN)).asks).toEqual([]);
    // 拒绝的人改了主意，还是要对方答应
    expect(await add(LAN, HAI)).toMatchObject({ status: 'asked' });
    expect((await list(HAI)).asks).toEqual([{ id: LAN, name: '小蓝' }]);
    expect(await add(HAI, LAN)).toMatchObject({ status: 'friends' });
  });
  it('refuses odd requests', async () => {
    expect((await add(null, LAN)).status).toBe(401);
    expect((await call(HAI, 'PUT', `/friends/${HAI}`)).status).toBe(400);
    expect((await call(HAI, 'PUT', `/friends/${HAI.replaceAll('c', 'd')}`)).status).toBe(404);
    expect((await call(HAI, 'PUT', '/friends/someone')).status).toBe(404);
    await sql('UPDATE users SET nickname = NULL WHERE id = ?', ZHOU);
    expect((await call(ZHOU, 'PUT', `/friends/${HAI}`)).status).toBe(403);
    expect((await call(HAI, 'PUT', `/friends/${ZHOU}`)).status).toBe(404);
    await sql('UPDATE users SET muted_until = 9000000000 WHERE id = ?', HAI);
    expect((await call(HAI, 'PUT', `/friends/${LAN}`)).status).toBe(403);
    expect(env.DB.count('friendships')).toBe(0);
  });
  it('limits how many people one can ask', async () => {
    for (let i = 0; i < MAX_FRIENDS; i++) {
      const id = `dddddddd-0000-4000-8000-${String(i).padStart(12, '0')}`;
      await sql('INSERT INTO users (id, name, nickname, created_at) VALUES (?, ?, ?, 0)', id, 'x', `人${i}`);
      await sql("INSERT INTO friendships (a, b, status, actor) VALUES (?, ?, 'asked', ?)", HAI, id, HAI);
    }
    expect((await call(HAI, 'PUT', `/friends/${LAN}`)).status).toBe(400);
  });
});

describe('private messages', () => {
  it('reach the friend and the sender’s other pages, nobody else', async () => {
    await befriend(HAI, LAN);
    const [hai, lan, zhou] = [HAI, LAN, ZHOU].map(online);
    const { message } = await say(HAI, LAN, ' 在吗\n ');
    expect(message).toMatchObject({ user: HAI, text: '在吗' });
    const pushed = { type: 'direct', between: [HAI, LAN], message };
    expect(lan).toEqual([pushed]);
    expect(hai).toEqual([pushed]);
    expect(zhou).toEqual([]);
    expect((await read(LAN, HAI)).messages).toEqual([message]);
  });
  it('are only for friends', async () => {
    expect((await say(HAI, LAN, 'hi')).status).toBe(403);
    await add(HAI, LAN);
    expect((await say(HAI, LAN, 'hi')).status).toBe(403);
    await add(LAN, HAI);
    await say(HAI, LAN, '秘密');
    for (const res of [await read(ZHOU, LAN), await read(ZHOU, HAI), await read(null, HAI)])
      expect(JSON.stringify(res)).not.toContain('秘密');
    expect((await say(HAI, LAN, ' ')).status).toBe(400);
    await drop(LAN, HAI);
    expect((await say(HAI, LAN, 'hi')).status).toBe(403);
    expect(env.DB.count('direct_messages')).toBe(0);
  });
  it('count as unread until read, on both sides separately', async () => {
    await befriend(HAI, LAN);
    await befriend(ZHOU, LAN);
    await say(HAI, LAN, '一');
    const { message } = await say(HAI, LAN, '二');
    await say(LAN, HAI, '三');
    const unread = async (who) => (await list(who)).friends.map((f) => [f.name, f.unread]);
    expect(await unread(LAN)).toEqual([
      ['小海', 2],
      ['小舟', 0],
    ]);
    expect(await unread(HAI)).toEqual([['小蓝', 1]]);
    const mark = (id) => call(LAN, 'PUT', `/friends/${HAI}/read`, { id });
    expect((await mark('x')).status).toBe(400);
    await mark(message.id);
    await mark(1); // 不会退回去
    expect((await unread(LAN))[0]).toEqual(['小海', 0]);
    expect(await unread(HAI)).toEqual([['小蓝', 1]]);
  });
  it('are saved even when nothing can be pushed', async () => {
    await befriend(HAI, LAN);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    env.INBOXES.get = () => ({ fetch: async () => Promise.reject(new Error('down')) });
    expect((await say(HAI, LAN, '在吗')).status).toBe(200);
    expect((await read(LAN, HAI)).messages).toHaveLength(1);
  });
  it('keep only the latest of each pair', async () => {
    await befriend(HAI, LAN);
    await befriend(ZHOU, LAN);
    await say(ZHOU, LAN, '别的对话');
    for (let i = 2; i < KEEP_DIRECT + 20; i++)
      await sql('INSERT INTO direct_messages (a, b, sender, text, sent_at) VALUES (?, ?, ?, ?, 0)', LAN, HAI, HAI, 'x');
    await say(HAI, LAN, '最新');
    const { messages } = await read(LAN, HAI);
    expect(messages).toHaveLength(KEEP_DIRECT);
    expect(messages.at(-1).text).toBe('最新');
    expect(env.DB.count('direct_messages')).toBe(KEEP_DIRECT + 1);
  });
  it('disappear with either account', async () => {
    await befriend(HAI, LAN);
    await say(HAI, LAN, '再见');
    await call(LAN, 'DELETE', '/me');
    expect(env.DB.count('friendships')).toBe(0);
    expect(env.DB.count('direct_messages')).toBe(0);
    expect((await list(HAI)).friends).toEqual([]);
  });
});

describe('the inbox connection', () => {
  const connect = (who, headers) => {
    const h = new Map(
      Object.entries({ upgrade: 'websocket', origin: SITE, cookie: `__Host-session=${who}`, ...headers }),
    );
    return joinInbox({ headers: { get: (k) => h.get(k.toLowerCase()) ?? null } }, env);
  };
  it('is only for the owner, from this site', async () => {
    env.INBOXES.get = (id) => ({ fetch: async () => id });
    expect(await connect(HAI)).toBe(HAI);
    await expect(connect('')).rejects.toMatchObject({ status: 401 });
    await expect(connect(HAI, { origin: 'https://evil.example' })).rejects.toMatchObject({ status: 403 });
    await expect(connect(HAI, { upgrade: '' })).rejects.toMatchObject({ status: 426 });
  });
});
