import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFriends } from '../src/app/friends.js';
import { fakeSockets } from './helpers/fakeSocket.js';

const LAN = { id: 'lan', name: '小蓝' },
  ZHOU = { id: 'zhou', name: '小舟' };
const msg = (id, user, text = `第 ${id} 条`) => ({ id, user, text, at: id });

/** 假的账号：server 是接口现在会回答的内容，calls 记下发出去的请求 */
let server, calls, listeners, account, friends, news, sockets, fake;
beforeEach(() => {
  vi.useFakeTimers();
  server = { friends: [{ ...LAN, unread: 0 }], asks: [], asked: [], messages: [] };
  calls = [];
  listeners = new Set();
  news = [];
  fake = fakeSockets();
  sockets = fake.sockets;
  account = {
    state: { status: 'in', nickname: '小海' },
    inboxUrl: 'wss://api/inbox',
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async request(method, path, body) {
      calls.push([method, path, ...(body ? [body] : [])]);
      if (path === '/friends') return structuredClone(server);
      if (method === 'POST') return { message: msg(calls.length + 100, 'me', body.text) };
      if (path.endsWith('/messages')) return { messages: structuredClone(server.messages) };
      return method === 'PUT' && !body ? { status: 'asked' } : null;
    },
  };
  create();
});
afterEach(() => {
  friends.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function create() {
  friends = createFriends({
    account,
    onChange() {},
    onNews: (text) => news.push(text),
    WebSocketImpl: fake.FakeSocket,
  });
}
const signIn = (state) => {
  account.state = state;
  for (const fn of listeners) fn(state);
};
/** 收件箱推来一条，等它处理完 */
async function push(data) {
  sockets.at(-1).get(data);
  await vi.advanceTimersByTimeAsync(0);
}
const direct = (message) => push({ type: 'direct', between: ['me', 'lan'], message });
const reads = () => calls.filter(([, path]) => path.endsWith('/read')).map(([, , body]) => body.id);

describe('the friend list', () => {
  it('is only for people with a login and a nickname', async () => {
    friends.dispose();
    account.state = { status: 'in', nickname: null };
    create();
    expect(sockets).toHaveLength(1); // 只有 beforeEach 里那个
    expect(friends.relation('lan')).toBe('off');
    signIn({ status: 'in', nickname: '小海' });
    await push({ type: 'hello' });
    expect(friends.relation('lan')).toBe('friend');
    signIn({ status: 'out', nickname: null });
    expect(friends.state).toMatchObject({ ready: false, friends: [] });
    expect(sockets.at(-1).closed).toBe(true);
  });
  it('announces requests and acceptances, but not what was already there', async () => {
    server.asks = [ZHOU];
    await push({ type: 'hello' });
    expect(news).toEqual([]);
    expect(friends.waiting).toBe(1);
    expect(friends.relation('zhou')).toBe('asks');
    server.asks = [ZHOU, { id: 'x', name: '小明' }];
    server.asked = [{ id: 'y', name: '小红' }];
    await push({ type: 'friends' });
    server.asked = [];
    server.friends.push({ id: 'y', name: '小红', unread: 0 });
    await push({ type: 'friends' });
    expect(news).toEqual(['小明 想加你为好友', '你和 小红 是好友了']);
  });
  it('closes a conversation when the friend is gone', async () => {
    await push({ type: 'hello' });
    await friends.open('lan');
    server.friends = [];
    await push({ type: 'friends' });
    expect(friends.state.open).toBeNull();
  });
});

describe('conversations', () => {
  beforeEach(() => push({ type: 'hello' }));

  it('count unread messages until opened', async () => {
    await direct(msg(1, 'lan', '在吗'));
    await direct(msg(2, 'me')); // 自己在别的设备上说的
    expect(friends.waiting).toBe(1);
    expect(news).toEqual(['小蓝：在吗']);
    server.messages = [msg(1, 'lan', '在吗'), msg(2, 'me')];
    await friends.open('lan');
    expect(friends.waiting).toBe(0);
    expect(friends.state.open.messages.map((m) => m.id)).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toEqual([2]);
  });
  it('show new messages at once and mark them read together', async () => {
    await friends.open('lan');
    await direct(msg(1, 'lan'));
    await direct(msg(2, 'lan'));
    await direct(msg(2, 'lan'));
    expect(friends.state.open.messages.map((m) => m.id)).toEqual([1, 2]);
    expect(news).toEqual([]);
    expect(reads()).toEqual([]);
    friends.close(); // 关掉时不等倒计时
    expect(reads()).toEqual([2]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads()).toEqual([2]);
  });
  it('do not lose a message that arrives while older ones are loading', async () => {
    let answer;
    const { request } = account;
    account.request = (method, path, body) =>
      path.endsWith('/messages') ? new Promise((r) => (answer = r)) : request(method, path, body);
    const opening = friends.open('lan');
    await direct(msg(3, 'lan'));
    answer({ messages: [msg(1, 'lan'), msg(2, 'me')] });
    await opening;
    expect(friends.state.open.messages.map((m) => m.id)).toEqual([1, 2, 3]);
  });
  it('send one after another, and keep going after a failure', async () => {
    await friends.open('lan');
    const order = [];
    let fail = true;
    account.request = async (method, path, { text }) => {
      order.push(`${text} 开始`);
      await new Promise((r) => setTimeout(r, 100));
      order.push(`${text} 结束`);
      if (fail) throw new Error(((fail = false), '网络断了'));
      return { message: msg(order.length, 'me', text) };
    };
    const first = expect(friends.say('一')).rejects.toThrow('网络断了');
    const second = friends.say('二');
    await vi.advanceTimersByTimeAsync(200);
    await Promise.all([first, second]);
    expect(order).toEqual(['一 开始', '一 结束', '二 开始', '二 结束']);
    expect(friends.state.open.messages.map((m) => m.text)).toEqual(['二']);
  });
  it('catch up after a lost connection', async () => {
    await friends.open('lan');
    server.messages = [msg(5, 'lan', '断线时说的')];
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    sockets.at(-1).dispatchEvent(new Event('close'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    await push({ type: 'hello' });
    expect(friends.state.open.messages.map((m) => m.text)).toEqual(['断线时说的']);
  });
  it('ignore answers that arrive after logging out', async () => {
    let answer;
    account.request = () => new Promise((r) => (answer = r));
    sockets.at(-1).get({ type: 'friends' });
    signIn({ status: 'out', nickname: null });
    answer(server);
    await vi.advanceTimersByTimeAsync(0);
    expect(friends.state.ready).toBe(false);
  });
});
