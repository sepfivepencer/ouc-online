// 这所学校的房间（api/room.js）的连接。聊天面板（chatPanel.js）用它收发消息，crowdView.js 用它报告和接收位置。
import { createLiveSocket } from './liveSocket.js';

/** 屏幕上最多留多少条 */
const MAX_SHOWN = 200;

/**
 * 这所学校的房间编号，用 OSM 编号。不能用 campus.id：同一个清华，内置的叫 tsinghua，搜索出来的叫 r7469216，会分成两个房间。
 * @param {{id:string, osm?:{type:string, id:number}}} campus
 * @returns {string|null} null 表示不是从 OSM 来的，没有聊天室
 */
export function roomIdOf({ id, osm }) {
  if (osm) return `${osm.type[0]}${osm.id}`;
  return /^[nwr]\d+$/.test(id) ? id : null;
}

/** 合并两组消息，按编号去重、排序：重连后服务器会再发一遍最近的消息 */
export const mergeMessages = (a, b) =>
  [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id).slice(-MAX_SHOWN);

/**
 * @typedef {{id:number, user:string, name:string, text:string, at:number, reports?:number}} Message
 * @typedef {object} Listener
 * @property {(state:object)=>void} [change] 状态变了
 * @property {(text:string, of:string)=>void} [error] 房间拒绝了刚才的操作，of 是哪种操作（say、report、remove、mute）
 * @property {(msg:object)=>void} [crowd] 关于别人的样子和位置：hello、appear、move、left；断开时是 lost
 *
 * @param {{url:string, WebSocketImpl?:typeof WebSocket}} opts url：account.roomUrl 的结果
 */
export function createChatRoom({ url, WebSocketImpl }) {
  /** @type {{status:'connecting'|'open'|'lost', me:object|null, online:{id:string,name:string}[], guests:number, messages:Message[]}} */
  let state = { status: 'connecting', me: null, online: [], guests: 0, messages: [] };
  /** @type {Set<Listener>} */
  const listeners = new Set();
  const tell = (what, ...args) => {
    for (const l of listeners) l[what]?.(...args);
  };
  /** 刚连上、服务器还在读旧消息时，别人的新消息可能先到，先存在这里；读完后是 null */
  let early = [];
  const set = (patch) => {
    state = { ...state, ...patch };
    tell('change', state);
  };

  const handlers = {
    // 断线期间可能有消息被删掉，所以重连后以服务器发来的为准
    hello(msg) {
      const { me, online, guests, messages } = msg;
      const all = mergeMessages(messages, early);
      early = null;
      set({ status: 'open', me, online, guests, messages: all });
      tell('crowd', msg);
    },
    said({ message }) {
      if (early) early.push(message);
      else set({ messages: mergeMessages(state.messages, [message]) });
    },
    removed({ ids }) {
      const gone = new Set(ids);
      set({ messages: state.messages.filter((m) => !gone.has(m.id)) });
    },
    reported({ id, reports }) {
      set({ messages: state.messages.map((m) => (m.id === id ? { ...m, reports } : m)) });
    },
    people: ({ online, guests }) => set({ online, guests }),
    error: ({ text, of }) => tell('error', text, of),
    appear: (msg) => tell('crowd', msg),
    move: (msg) => tell('crowd', msg),
    left: (msg) => tell('crowd', msg),
  };
  const socket = createLiveSocket({
    url,
    WebSocketImpl,
    onConnecting: () => {
      early = [];
    },
    onMessage: (msg) => {
      if (Object.hasOwn(handlers, msg.type)) handlers[msg.type](msg);
    },
    onLost: () => {
      set({ status: 'lost', online: [], guests: 0 });
      tell('crowd', { type: 'lost' });
    },
  });
  const send = (msg) => {
    if (state.status !== 'open') return false;
    socket.send(msg);
    return true;
  };

  return {
    get state() {
      return state;
    },
    /** @param {Listener} listener @returns {()=>void} 不再听 */
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** @returns {boolean} false 表示现在没连上，没有发出去 */
    say: (text) => send({ type: 'say', text }),
    report: (id) => send({ type: 'report', id }),
    /** 撤回自己的；管理员可以删除别人的 */
    remove: (id) => send({ type: 'remove', id }),
    mute: (id) => send({ type: 'mute', id }),
    /** 告诉别人我长什么样、站在哪里 @param {string} avatar 角色的 10 个字符 @param {number[]|null} at crowd.js 里 toWire 的结果 */
    appear: (avatar, at) => send({ type: 'appear', avatar, at }),
    move: (at) => send({ type: 'move', at }),
    /** 登录、退出或改了昵称后调用：房间是在连接时认人的 */
    reconnect() {
      set({ status: 'connecting' });
      socket.reconnect();
    },
    dispose: socket.dispose,
  };
}
