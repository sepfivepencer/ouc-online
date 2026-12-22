// 聊天室的连接：连上这所学校的房间（api/room.js），收发消息，断线后自动重连。界面在 chatPanel.js。

/** 断线后等多久再连（毫秒），一次比一次久，免得服务器出问题时大家一起猛连 */
const RETRY = [1000, 2000, 5000, 10_000, 30_000, 60_000, 120_000];
/** 每隔这么久问一次连接还在不在。手机切换网络时，连接断了浏览器也不一定知道 */
const PING_MS = 40_000;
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

/**
 * @typedef {{id:number, user:string, name:string, text:string, at:number, reports?:number}} Message
 * @param {{url:string, onChange:(state:object)=>void, onError:(text:string, of?:string)=>void, WebSocketImpl?:typeof WebSocket}} opts
 *   url：account.roomUrl 的结果；onError：房间拒绝了刚才的操作，of 是哪种操作（say、report、remove、mute）
 */
export function createChatRoom({ url, onChange, onError, WebSocketImpl = globalThis.WebSocket }) {
  /** @type {{status:'connecting'|'open'|'lost', me:object|null, online:{id:string,name:string}[], guests:number, messages:Message[]}} */
  let state = { status: 'connecting', me: null, online: [], guests: 0, messages: [] };
  let ws = null,
    tries = 0,
    retryTimer = 0,
    pingTimer = 0,
    waiting = false, // 发了 ping，还没收到 pong
    disposed = false;
  const set = (patch) => {
    state = { ...state, ...patch };
    onChange(state);
  };
  /** 按编号去重、排序：重连后服务器会再发一遍最近的消息 */
  const merge = (a, b) =>
    [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id).slice(-MAX_SHOWN);

  const handlers = {
    // 断线期间可能有消息被删掉，所以重连后以服务器发来的为准
    hello({ me, online, guests, messages }) {
      tries = 0;
      set({ status: 'open', me, online, guests, messages: merge(messages, early) });
      early = null;
    },
    said({ message }) {
      // 刚连上、服务器还在读旧消息时，别人的新消息可能先到
      if (early) early.push(message);
      else set({ messages: merge(state.messages, [message]) });
    },
    removed({ ids }) {
      const gone = new Set(ids);
      set({ messages: state.messages.filter((m) => !gone.has(m.id)) });
    },
    reported({ id, reports }) {
      set({ messages: state.messages.map((m) => (m.id === id ? { ...m, reports } : m)) });
    },
    people: ({ online, guests }) => set({ online, guests }),
    error: ({ text, of }) => onError(text, of),
  };
  let early = [];

  function connect() {
    clearTimeout(retryTimer);
    drop();
    early = [];
    waiting = false;
    const mine = (ws = new WebSocketImpl(url));
    mine.addEventListener('message', ({ data }) => {
      if (mine !== ws) return;
      if (data === 'pong') {
        waiting = false;
        return;
      }
      const msg = JSON.parse(data);
      if (Object.hasOwn(handlers, msg.type)) handlers[msg.type](msg);
    });
    // 连不上和断开都会触发 close，不用另外处理 error
    mine.addEventListener('close', () => {
      if (mine === ws) lost();
    });
    pingTimer = setInterval(() => {
      if (mine.readyState !== 1) return;
      if (waiting) return lost();
      waiting = true;
      mine.send('ping');
    }, PING_MS);
  }
  /** 丢掉现在的连接，它之后的事件都不理 */
  function drop() {
    clearInterval(pingTimer);
    const old = ws;
    ws = null;
    old?.close();
  }
  function lost() {
    drop();
    if (disposed) return;
    set({ status: 'lost', online: [], guests: 0 });
    const wait = RETRY[Math.min(tries++, RETRY.length - 1)];
    retryTimer = setTimeout(connect, wait * (0.75 + Math.random() / 2));
  }
  /** 网络恢复或切回这个网页时马上重连，不等倒计时 */
  const wake = () => {
    if (state.status === 'lost' && !document.hidden) connect();
  };
  globalThis.addEventListener?.('online', wake);
  globalThis.document?.addEventListener('visibilitychange', wake);

  const send = (msg) => {
    if (state.status !== 'open') return false;
    ws.send(JSON.stringify(msg));
    return true;
  };
  connect();

  return {
    get state() {
      return state;
    },
    /** @returns {boolean} false 表示现在没连上，没有发出去 */
    say: (text) => send({ type: 'say', text }),
    report: (id) => send({ type: 'report', id }),
    /** 撤回自己的；管理员可以删除别人的 */
    remove: (id) => send({ type: 'remove', id }),
    mute: (id) => send({ type: 'mute', id }),
    /** 登录、退出或改了昵称后调用：房间是在连接时认人的 */
    reconnect() {
      tries = 0;
      set({ status: 'connecting' });
      connect();
    },
    dispose() {
      disposed = true;
      clearTimeout(retryTimer);
      drop();
      globalThis.removeEventListener?.('online', wake);
      globalThis.document?.removeEventListener('visibilitychange', wake);
    },
  };
}
