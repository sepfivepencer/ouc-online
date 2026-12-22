import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createChatRoom, roomIdOf } from '../src/app/chatRoom.js';

let sockets, room, states, errors;
class FakeSocket extends EventTarget {
  constructor(url) {
    super();
    Object.assign(this, { url, sent: [], readyState: 1, closed: false });
    sockets.push(this);
  }
  send(data) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  get(data) {
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    this.dispatchEvent(Object.assign(new Event('message'), { data: text }));
  }
}
const msg = (id, text = `第 ${id} 条`) => ({ id, user: 'u1', name: '小海', text, at: id });
const hello = (messages = [], more) => ({ type: 'hello', me: null, online: [], guests: 1, messages, ...more });
const ids = () => room.state.messages.map((m) => m.id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  sockets = [];
  states = [];
  errors = [];
  room = createChatRoom({
    url: 'wss://api/rooms/r15505849',
    onChange: (s) => states.push(s),
    onError: (...e) => errors.push(e),
    WebSocketImpl: FakeSocket,
  });
});
afterEach(() => {
  room.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('which room', () => {
  const builtin = (id) =>
    JSON.parse(readFileSync(new URL(`../data/schools/${id}/campus.json`, import.meta.url), 'utf8'));
  it('is the same for a built-in school and the same school found by searching', () => {
    expect(roomIdOf(builtin('tsinghua'))).toBe('r7469216');
    expect(roomIdOf({ id: 'r7469216', osm: { type: 'relation', id: 7469216 } })).toBe('r7469216');
    expect(roomIdOf(builtin('ouc-west'))).toBe('r15505849');
  });
  it('also works without an osm field, but not for hand-made campuses', () => {
    expect(roomIdOf({ id: 'w1330709889' })).toBe('w1330709889');
    expect(roomIdOf({ id: 'my-school' })).toBeNull();
  });
});

describe('messages', () => {
  it('shows old ones first, then new ones, each once and in order', () => {
    const [ws] = sockets;
    ws.get({ type: 'said', message: msg(3) }); // 比旧消息先到
    expect(ids()).toEqual([]);
    ws.get(hello([msg(1), msg(2)]));
    ws.get({ type: 'said', message: msg(5) });
    ws.get({ type: 'said', message: msg(4) });
    ws.get({ type: 'said', message: msg(5) });
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    ws.get({ type: 'removed', ids: [2, 99] });
    ws.get({ type: 'reported', id: 3, reports: 2 });
    expect(ids()).toEqual([1, 3, 4, 5]);
    expect(room.state.messages[1].reports).toBe(2);
  });
  it('sends only while connected, and passes refusals on', () => {
    const [ws] = sockets;
    expect(room.say('早')).toBe(false);
    ws.get(hello());
    expect(room.say('早')).toBe(true);
    expect(JSON.parse(ws.sent[0])).toEqual({ type: 'say', text: '早' });
    ws.get({ type: 'error', of: 'say', text: '说得太快了' });
    ws.get({ type: '以后才有的消息' });
    ws.get({ type: 'constructor' });
    expect(errors).toEqual([['说得太快了', 'say']]);
  });
});

describe('connection', () => {
  it('comes back by itself, waiting longer each time, and drops messages deleted meanwhile', () => {
    sockets[0].get(hello([msg(1), msg(2)]));
    sockets[0].dispatchEvent(new Event('close'));
    expect(room.state.status).toBe('lost');
    expect(ids()).toEqual([1, 2]); // 断线时旧消息还看得到
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    sockets[1].dispatchEvent(new Event('close'));
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(3);
    sockets[2].get(hello([msg(2), msg(3)]));
    expect(room.state.status).toBe('open');
    expect(ids()).toEqual([2, 3]);
  });
  it('notices a dead connection that the browser still thinks is open', () => {
    sockets[0].get(hello());
    vi.advanceTimersByTime(40_000);
    expect(sockets[0].sent).toEqual(['ping']);
    sockets[0].get('pong');
    vi.advanceTimersByTime(40_000);
    expect(room.state.status).toBe('open');
    vi.advanceTimersByTime(40_000);
    expect(room.state.status).toBe('lost');
    expect(sockets[0].closed).toBe(true);
  });
  it('ignores the old connection after reconnecting', () => {
    sockets[0].get(hello([msg(1)]));
    room.reconnect();
    sockets[1].get(hello([msg(1)], { me: { id: 'u1', name: '小海', admin: false } }));
    sockets[0].get({ type: 'said', message: msg(9) });
    sockets[0].dispatchEvent(new Event('close'));
    expect(ids()).toEqual([1]);
    expect(room.state).toMatchObject({ status: 'open', me: { name: '小海' } });
  });
  it('stays quiet after leaving the campus', () => {
    sockets[0].get(hello());
    room.dispose();
    const seen = states.length;
    sockets[0].dispatchEvent(new Event('close'));
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(states).toHaveLength(seen);
  });
});
