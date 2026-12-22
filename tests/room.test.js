import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle } from '../api/core.js';
import { EMPTY_FOR, KEEP, MAX_TEXT, REPORTS_TO_REMOVE, Room, cleanText } from '../api/room.js';
import { sha256 } from '../api/http.js';
import { memoryD1 } from './helpers/memoryD1.js';

const SITE = 'https://gtaschool.tech';
const ADMIN = '251722799';
/** 海大西海岸和清华的 OSM 编号 */
const OUC = 'r15505849',
  THU = 'r7469216';

/** 冒充 Cloudflare：每个名字一个房间。连接是假的，Room 里的逻辑和 SQL 是真的 */
function fakeRooms(env) {
  const rooms = new Map();
  return {
    idFromName: (name) => name,
    /** 闹钟到时间就响。每次都新建 Room，就像休眠后重新载入 */
    async ringAlarms() {
      for (const [name, { ctx }] of rooms) {
        if (ctx.alarmAt === null || ctx.alarmAt > Date.now()) continue;
        ctx.alarmAt = null;
        rooms.set(name, new Room(ctx, env));
        await rooms.get(name).alarm();
      }
    },
    get: (name) => ({
      async fetch(url, { headers }) {
        if (!rooms.has(name)) {
          const sockets = [];
          const stored = new Map();
          const ctx = {
            sockets,
            alarmAt: null,
            storage: {
              put: async (k, v) => void stored.set(k, v),
              get: async (k) => stored.get(k),
              setAlarm: async (at) => void (ctx.alarmAt = at),
            },
            acceptWebSocket: (ws) => sockets.push(ws),
            getWebSockets: () => [...sockets],
            setWebSocketAutoResponse() {},
          };
          rooms.set(name, new Room(ctx, env));
        }
        const room = rooms.get(name);
        const ws = fakeSocket(room);
        await room.join(ws, JSON.parse(decodeURIComponent(headers['X-Person'])));
        return { status: 101, ws };
      },
    }),
  };
}
function fakeSocket(room) {
  let attachment = null;
  const got = [];
  return {
    got,
    closed: null,
    serializeAttachment(v) {
      attachment = structuredClone(v);
    },
    deserializeAttachment: () => structuredClone(attachment),
    send(text) {
      if (this.closed) throw new Error('closed');
      got.push(JSON.parse(text));
    },
    close(code) {
      this.closed = code;
    },
    // 下面是测试用的
    say(text) {
      return this.emit({ type: 'say', text });
    },
    emit: (msg) => room.webSocketMessage(ws(), typeof msg === 'string' ? msg : JSON.stringify(msg)),
    async leave() {
      const i = room.ctx.sockets.indexOf(ws());
      const done = room.webSocketClose(ws());
      room.ctx.sockets.splice(i, 1);
      await done;
    },
    last: (type) => got.findLast((m) => m.type === type),
    texts: () => got.filter((m) => m.type === 'said').map((m) => m.message.text),
  };
  function ws() {
    return room.ctx.sockets.find((s) => s.got === got);
  }
}

let env, people;
beforeEach(() => {
  vi.stubGlobal('WebSocketRequestResponsePair', class {});
  env = { DB: memoryD1(), SITE, API: 'https://api.gtaschool.tech', ADMIN_GITHUB_IDS: `1, ${ADMIN}` };
  env.ROOMS = fakeRooms(env);
  people = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 建一个登录好的用户，返回 Cookie */
async function user(nickname, github = String(1000 + people)) {
  const id = `u${++people}`;
  const run = (sql, ...args) =>
    env.DB.prepare(sql)
      .bind(...args)
      .run();
  await run('INSERT INTO users (id, name, nickname, created_at) VALUES (?, ?, ?, 0)', id, `gh-${id}`, nickname);
  await run("INSERT INTO identities (provider, subject, user_id) VALUES ('github', ?, ?)", github, id);
  await run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', await sha256(id), id, 9e9);
  return id;
}
async function connect(room, token = null, headers = {}) {
  // Node 的 Request 不让设置 Upgrade，所以用最小的替身
  const h = new Map(
    Object.entries({ upgrade: 'websocket', origin: SITE, cookie: token ? `__Host-session=${token}` : '', ...headers }),
  );
  const request = {
    method: 'GET',
    url: `https://api.gtaschool.tech/rooms/${room}`,
    headers: { get: (k) => h.get(k.toLowerCase()) ?? null },
  };
  return handle(request, env);
}
const enter = async (room, token) => (await connect(room, token)).ws;

describe('entering a room', () => {
  it('lets anyone read, and shows who is there', async () => {
    const hai = await enter(OUC, await user('小海'));
    expect(hai.last('hello')).toEqual({
      type: 'hello',
      me: { id: 'u1', name: '小海', admin: false },
      key: expect.any(String),
      messages: [],
      online: [{ id: 'u1', name: '小海' }],
      guests: 0,
      others: [],
    });
    await hai.say('有人吗');
    const guest = await enter(OUC);
    expect(guest.last('hello')).toMatchObject({ me: null, guests: 1, messages: [{ name: '小海', text: '有人吗' }] });
    expect(hai.last('people')).toMatchObject({ guests: 1 });
    await guest.leave();
    expect(hai.last('people')).toMatchObject({ guests: 0 });
  });
  it('counts someone with two tabs open once', async () => {
    const id = await user('小海');
    await enter(OUC, id);
    const again = await enter(OUC, id);
    expect(again.last('hello').online).toHaveLength(1);
  });
  it('keeps schools apart', async () => {
    const id = await user('小海');
    const ouc = await enter(OUC, id),
      thu = await enter(THU, id);
    await ouc.say('海大');
    expect(thu.texts()).toEqual([]);
    expect((await enter(THU)).last('hello').messages).toEqual([]);
  });
  it('refuses other sites, plain requests and odd school ids', async () => {
    const id = await user('小海');
    expect((await connect(OUC, id, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await connect(OUC, id, { upgrade: '' })).status).toBe(426);
    for (const odd of ['No Such', 'ouc-west', 'r1e5', 'r']) expect((await connect(odd, id)).status, odd).toBe(404);
    env.WRITE_LIMITER = { limit: async () => ({ success: false }) };
    expect((await connect(OUC, id)).status).toBe(429);
    env.ROOMS = undefined;
    expect((await connect(OUC, id)).status).toBe(503);
  });
});

describe('talking', () => {
  it('reaches everyone, sender included', async () => {
    const a = await enter(OUC, await user('小海')),
      b = await enter(OUC, await user('小蓝'));
    await a.say('  你好\n\u202e世界 👨‍👩‍👧 ');
    const { message } = b.last('said');
    expect(message).toMatchObject({ user: 'u1', name: '小海', text: '你好 世界 👨‍👩‍👧' });
    expect(a.last('said').message).toEqual(message);
  });
  it('needs a login and a nickname, so a GitHub name never leaks', async () => {
    const guest = await enter(OUC),
      unnamed = await enter(OUC, await user(null));
    await guest.say('hi');
    await unnamed.say('hi');
    expect(guest.last('error').text).toMatch('登录');
    expect(unnamed.last('error').text).toMatch('昵称');
    expect(env.DB.count('chat_messages')).toBe(0);
    expect(JSON.stringify([guest.got, unnamed.got])).not.toContain('gh-');
  });
  it('shortens long messages and ignores empty or broken ones', async () => {
    const a = await enter(OUC, await user('小海'));
    await a.say('😀'.repeat(MAX_TEXT + 5));
    expect([...a.last('said').message.text]).toHaveLength(MAX_TEXT);
    for (const bad of [' \n ', 7, null]) await a.say(bad);
    for (const bad of ['{', 'null', '[]', '{"type":"constructor"}']) await a.emit(bad);
    expect(env.DB.count('chat_messages')).toBe(1);
    expect(cleanText(undefined)).toBe('');
  });
  it('slows down fast talkers and cuts off floods', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const id = await user('小海');
    const a = await enter(OUC, id),
      other = await enter(OUC, id);
    for (let i = 0; i < 6; i++) await a.say(`${i}`);
    await other.say('换个网页也一样');
    expect(a.texts()).toEqual(['0', '1', '2', '3', '4']);
    expect(a.last('error').text).toMatch('太快');
    expect(other.last('error').text).toMatch('太快');
    vi.advanceTimersByTime(11_000);
    await a.say('好了');
    expect(a.texts()).toContain('好了');
    for (let i = 0; i < 40; i++) await other.emit('{}');
    expect(other.closed).toBe(1008);
    expect(a.closed).toBe(null);
  });
  it('keeps only the latest messages of each school', async () => {
    const id = await user('小海');
    const add = env.DB.sqlite.prepare(
      'INSERT INTO chat_messages (room_id, user_id, text, sent_at) VALUES (?, ?, ?, 0)',
    );
    for (let i = 1; i < KEEP + 60; i++) add.run(i <= 10 ? THU : OUC, id, String(i));
    const a = await enter(OUC, id);
    expect(a.last('hello').messages).toHaveLength(50);
    expect(a.last('hello').messages.at(-1).text).toBe(String(KEEP + 59));
    await a.say('第 260 条');
    expect(env.DB.count("chat_messages WHERE room_id = 'r15505849'")).toBe(KEEP);
    expect(env.DB.count("chat_messages WHERE room_id = 'r7469216'")).toBe(10);
  });
});

describe('when everyone has left', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  /** 过了这么久，到时间的闹钟会响 */
  const pass = (ms) => {
    vi.advanceTimersByTime(ms);
    return env.ROOMS.ringAlarms();
  };
  it('clears that school after a few minutes, and no other', async () => {
    const id = await user('小海');
    const ouc = await enter(OUC, id),
      thu = await enter(THU, id);
    await ouc.say('海大');
    await thu.say('清华');
    await ouc.leave();
    await pass(EMPTY_FOR - 1000);
    expect(env.DB.count('chat_messages')).toBe(2);
    await pass(1000);
    expect((await enter(OUC)).last('hello').messages).toEqual([]);
    expect((await enter(THU)).last('hello').messages).toHaveLength(1);
  });
  it('waits while anyone is there, even a guest', async () => {
    const hai = await enter(OUC, await user('小海')),
      guest = await enter(OUC);
    await hai.say('先走了');
    await hai.leave();
    await pass(EMPTY_FOR * 2);
    expect(env.DB.count('chat_messages')).toBe(1);
    await guest.leave();
    await pass(EMPTY_FOR);
    expect(env.DB.count('chat_messages')).toBe(0);
  });
  it('starts counting again when someone came back in time', async () => {
    const id = await user('小海');
    const first = await enter(OUC, id);
    await first.say('刷新一下');
    await first.leave();
    await pass(EMPTY_FOR - 1000);
    const again = await enter(OUC, id);
    expect(again.last('hello').messages).toHaveLength(1);
    await pass(2000); // 第一次定的闹钟响了，但是有人在
    expect(env.DB.count('chat_messages')).toBe(1);
    await again.leave();
    await pass(EMPTY_FOR - 1000);
    expect(env.DB.count('chat_messages')).toBe(1);
    await pass(1000);
    expect(env.DB.count('chat_messages')).toBe(0);
  });
});

describe('walking around', () => {
  const LOOK = 'QAEAAIICHX';
  const HERE = [358833330, 1200000000, 100, 90, 0],
    THERE = [358833400, 1200000000, 100, 90, 0];
  const appear = (ws, at = HERE, avatar = LOOK) => ws.emit({ type: 'appear', avatar, at });

  it('shows everyone to those already there and to those who come later', async () => {
    const hai = await enter(OUC, await user('小海')),
      guest = await enter(OUC);
    await appear(hai);
    await appear(guest, THERE);
    const { key } = hai.last('hello');
    expect(guest.last('appear')).toEqual({ type: 'appear', key, id: 'u1', name: '小海', avatar: LOOK, at: HERE });
    await hai.emit({ type: 'move', at: THERE });
    expect(guest.last('move')).toEqual({ type: 'move', key, at: THERE });
    expect(hai.last('move')).toBeUndefined(); // 自己不用收
    const late = await enter(OUC);
    expect(late.last('hello').others).toEqual([
      { key, id: 'u1', name: '小海', avatar: LOOK, at: THERE },
      { key: guest.last('hello').key, avatar: LOOK, at: THERE },
    ]);
    await hai.leave();
    expect(late.last('left')).toEqual({ type: 'left', key });
  });
  it('does not say who someone without a nickname is', async () => {
    const guest = await enter(OUC),
      unnamed = await enter(OUC, await user(null));
    await appear(unnamed);
    expect(guest.last('appear')).toEqual({
      type: 'appear',
      key: unnamed.last('hello').key,
      avatar: LOOK,
      at: HERE,
    });
  });
  it('ignores odd looks and hides people at odd places', async () => {
    const a = await enter(OUC),
      b = await enter(OUC);
    await a.emit({ type: 'move', at: HERE }); // 还没说长什么样
    for (const odd of [null, 7, 'short', '<b>1234567']) await appear(a, HERE, odd);
    expect(b.got.filter((m) => ['appear', 'move'].includes(m.type))).toEqual([]);
    await appear(a);
    for (const odd of [undefined, 'x', [1, 2], [1, 2, 3, 4, 'x'], [1e99, 0, 0, 0, 0], [0.5, 0, 0, 0, 0]]) {
      await a.emit({ type: 'move', at: odd });
      expect(b.last('move').at, String(odd)).toBeNull();
    }
  });
  it('has room for walking fast, but not for floods', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const a = await enter(OUC, await user('小海'));
    await appear(a);
    for (let i = 0; i < 60; i++) {
      await a.emit({ type: 'move', at: [i, 0, 0, 0, 0] });
      vi.advanceTimersByTime(250);
    }
    await a.say('边走边说');
    expect(a.texts()).toEqual(['边走边说']);
    expect(a.closed).toBeNull();
    for (let i = 0; i < 120; i++) await a.emit({ type: 'move', at: [i, 0, 0, 0, 0] });
    expect(a.closed).toBe(1008);
  });
  it('keeps someone muted after they walk on', async () => {
    const a = await enter(OUC, await user('坏人')),
      admin = await enter(OUC, await user('管理', ADMIN));
    await appear(a);
    await a.say('广告');
    await admin.emit({ type: 'mute', id: a.last('said').message.id });
    await a.emit({ type: 'move', at: THERE });
    await a.say('还来');
    expect(a.last('error').text).toMatch('禁言');
  });
});

describe('keeping order', () => {
  it('lets people take back their own words only', async () => {
    const a = await enter(OUC, await user('小海')),
      b = await enter(OUC, await user('小蓝'));
    await a.say('说错了');
    const { id } = a.last('said').message;
    await b.emit({ type: 'remove', id });
    expect(env.DB.count('chat_messages')).toBe(1);
    await a.emit({ type: 'remove', id });
    expect(b.last('removed')).toEqual({ type: 'removed', ids: [id] });
    expect(env.DB.count('chat_messages')).toBe(0);
  });
  it('removes a message after enough different people report it', async () => {
    const a = await enter(OUC, await user('坏人')),
      admin = await enter(OUC, await user('管理', ADMIN));
    await a.say('广告');
    const { id } = a.last('said').message;
    const reporters = [];
    for (let i = 0; i < REPORTS_TO_REMOVE; i++) reporters.push(await enter(OUC, await user(`路人${i}`)));
    await a.emit({ type: 'report', id }); // 举报自己的不算
    await reporters[0].emit({ type: 'report', id });
    await reporters[0].emit({ type: 'report', id }); // 重复的不算
    expect(admin.last('reported')).toEqual({ type: 'reported', id, reports: 1 });
    expect(a.last('reported')).toBeUndefined();
    expect((await enter(OUC, 'u2')).last('hello').messages[0].reports).toBe(1);
    expect((await enter(OUC, 'u1')).last('hello').messages[0]).not.toHaveProperty('reports');
    for (const r of reporters) await r.emit({ type: 'report', id });
    expect(a.last('removed')).toEqual({ type: 'removed', ids: [id] });
    expect(env.DB.count('chat_reports')).toBe(0);
  });
  it('lets only the admin delete and mute others', async () => {
    const a = await enter(OUC, await user('坏人')),
      b = await enter(OUC, await user('小蓝')),
      admin = await enter(OUC, await user('管理', ADMIN));
    expect(admin.last('hello').me.admin).toBe(true);
    await a.say('一');
    await a.say('二');
    const [one, two] = a.got.filter((m) => m.type === 'said').map((m) => m.message.id);
    await b.emit({ type: 'mute', id: one });
    expect(b.last('error').text).toMatch('管理员');
    await admin.emit({ type: 'remove', id: one });
    expect(b.last('removed').ids).toEqual([one]);
    await admin.emit({ type: 'mute', id: two });
    expect(b.last('removed').ids).toEqual([two]);
    await a.say('三');
    expect(a.last('error').text).toMatch('禁言');
    // 重新连接、换一所学校也还在禁言
    const again = await enter(THU, 'u1');
    await again.say('四');
    expect(again.last('error').text).toMatch('禁言');
    expect(env.DB.count('chat_messages')).toBe(0);
  });
  it('does not touch messages of another school', async () => {
    const id = await user('小海');
    const ouc = await enter(OUC, id),
      admin = await enter(THU, await user('管理', ADMIN));
    await ouc.say('海大');
    const { id: msg } = ouc.last('said').message;
    for (const type of ['remove', 'mute', 'report']) await admin.emit({ type, id: msg });
    await admin.emit({ type: 'remove', id: '1 OR 1=1' });
    expect(env.DB.count('chat_messages')).toBe(1);
    expect(env.DB.count('chat_reports')).toBe(0);
  });
  it('deletes what someone said together with the account', async () => {
    const a = await enter(OUC, await user('小海'));
    await a.say('再见');
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind('u1').run();
    expect(env.DB.count('chat_messages')).toBe(0);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await a.say('还在吗');
    expect(a.last('error').text).toMatch('再试');
  });
  it('closes the connection when messages cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    env.DB.sqlite.exec('DROP TABLE chat_reports; DROP TABLE chat_messages');
    expect((await enter(OUC)).closed).toBe(1011);
  });
});
