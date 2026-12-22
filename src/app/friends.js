// 好友和私聊的数据：从接口读好友列表和消息，新消息由收件箱（api/inbox.js）推过来。界面在 friendsPanel.js。
import { mergeMessages } from './chatRoom.js';
import { createLiveSocket } from './liveSocket.js';

/** 看着对话时来了新消息，等这么久（毫秒）再告诉服务器已读，连着来很多条也只告诉一次 */
const READ_DELAY = 3000;

/**
 * @typedef {{id:string, name:string}} Person
 * @typedef {{ready:boolean, friends:(Person & {unread:number})[], asks:Person[], asked:Person[], open:(Person & {messages:object[]|null})|null}} State
 *   ready：好友列表读到了（没登录、没起昵称、连不上时是 false）；asks：想加我的人；asked：我想加的人
 *   open：正在看的对话，messages 是 null 表示还在读
 */

/** @type {State} */
const EMPTY = { ready: false, friends: [], asks: [], asked: [], open: null };

/**
 * @param {{account:ReturnType<import('./account.js').createAccount>, onChange:()=>void, onNews?:(text:string)=>void, WebSocketImpl?:typeof WebSocket}} opts
 *   onNews：有人发来私聊（而且没开着和 TA 的对话）、想加我、答应了我
 */
export function createFriends({ account, onChange, onNews = () => {}, WebSocketImpl }) {
  let state = EMPTY;
  let socket = null,
    readTimer = 0;
  /** 换了账号就加一，之前发出去的请求回来时不再理会 */
  let session = 0;
  /** 一条发完再发下一条，免得顺序乱了 */
  let sending = Promise.resolve();
  const set = (patch) => {
    state = { ...state, ...patch };
    onChange();
  };
  const has = (list, id) => list.some((p) => p.id === id);
  const quietly = (promise) => promise.catch((err) => console.warn('[好友]', err));

  async function refresh() {
    const mine = session;
    const { friends, asks, asked } = await account.request('GET', '/friends');
    if (mine !== session) return;
    const before = state;
    const open = before.open && friends.find((f) => f.id === before.open.id);
    set({
      ready: true,
      friends: friends.map((f) => (f === open ? { ...f, unread: 0 } : f)),
      asks,
      asked,
      // 对方删了好友，对话也关掉；改了昵称就跟着变
      open: open ? { ...before.open, name: open.name } : null,
    });
    if (!before.ready) return;
    for (const p of asks) if (!has(before.asks, p.id)) onNews(`${p.name} 想加你为好友`);
    for (const p of friends) if (has(before.asked, p.id)) onNews(`你和 ${p.name} 是好友了`);
  }

  async function load(id) {
    const mine = session;
    const { messages } = await account.request('GET', `/friends/${id}/messages`);
    if (mine === session) addMessages(id, messages);
    if (state.open?.id === id) markRead(0);
  }
  /** 把消息放进正在看的对话；不是这个对话就不管 */
  function addMessages(id, messages) {
    if (state.open?.id === id)
      set({ open: { ...state.open, messages: mergeMessages(state.open.messages ?? [], messages) } });
  }
  /** 过一会儿告诉服务器，正在看的对话读到了最后一条 */
  function markRead(delay) {
    clearTimeout(readTimer);
    readTimer = setTimeout(sendRead, delay);
  }
  function sendRead() {
    if (!readTimer) return;
    clearTimeout(readTimer);
    readTimer = 0;
    const last = state.open?.messages?.at(-1);
    if (last) quietly(account.request('PUT', `/friends/${state.open.id}/read`, { id: last.id }));
  }

  const handlers = {
    // 每次连上（包括断线重连）都重新读一遍，补上断线时错过的
    hello() {
      quietly(refresh());
      if (state.open) quietly(load(state.open.id));
    },
    friends: () => quietly(refresh()),
    direct({ between, message }) {
      const friend = state.friends.find((f) => between.includes(f.id));
      if (!friend) return quietly(refresh());
      const fromFriend = message.user === friend.id;
      if (state.open?.id === friend.id) {
        addMessages(friend.id, [message]);
        if (fromFriend) markRead(READ_DELAY);
      } else if (fromFriend) {
        set({ friends: state.friends.map((f) => (f === friend ? { ...f, unread: f.unread + 1 } : f)) });
        onNews(`${friend.name}：${message.text}`);
      }
    },
  };

  function stop() {
    session++;
    clearTimeout(readTimer);
    readTimer = 0;
    socket?.dispose();
    socket = null;
  }
  const signedIn = ({ status, nickname }) => status === 'in' && Boolean(nickname);
  let on = false;
  const follow = (accountState) => {
    if (signedIn(accountState) === on) return;
    on = !on;
    if (on)
      socket = createLiveSocket({
        url: account.inboxUrl,
        WebSocketImpl,
        onMessage: (msg) => {
          if (Object.hasOwn(handlers, msg.type)) handlers[msg.type](msg);
        },
      });
    else {
      stop();
      state = EMPTY;
      onChange();
    }
  };
  const unwatch = account.onChange(follow);
  follow(account.state);

  return {
    get state() {
      return state;
    },
    /** 等我处理的：没读的私聊加上想加我的人 */
    get waiting() {
      return state.asks.length + state.friends.reduce((n, f) => n + f.unread, 0);
    },
    /** @returns {'off'|'friend'|'asks'|'asked'|'none'} 和这个人是什么关系；off 表示好友功能现在用不了 */
    relation(id) {
      if (!state.ready) return 'off';
      if (has(state.friends, id)) return 'friend';
      if (has(state.asks, id)) return 'asks';
      return has(state.asked, id) ? 'asked' : 'none';
    },
    /** 加好友，或者答应对方的申请 */
    async add(id) {
      await account.request('PUT', `/friends/${id}`);
      await refresh();
    },
    /** 取消申请、拒绝申请或删除好友 */
    async drop(id) {
      await account.request('DELETE', `/friends/${id}`);
      await refresh();
    },
    /** 打开和一个好友的对话 */
    async open(id) {
      const friend = state.friends.find((f) => f.id === id);
      if (!friend || state.open?.id === id) return;
      sendRead();
      set({
        open: { id, name: friend.name, messages: null },
        friends: state.friends.map((f) => (f === friend ? { ...f, unread: 0 } : f)),
      });
      await load(id);
    },
    close() {
      sendRead();
      if (state.open) set({ open: null });
    },
    /** 在正在看的对话里说一句 */
    say(text) {
      const { id } = state.open;
      const mine = session;
      const said = sending.then(() => account.request('POST', `/friends/${id}/messages`, { text }));
      sending = said.catch(() => {});
      return said.then(({ message }) => {
        if (mine === session) addMessages(id, [message]);
      });
    },
    dispose() {
      sendRead();
      stop();
      unwatch();
    },
  };
}
