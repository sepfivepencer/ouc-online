// 一直连着的 WebSocket：断线后自动重连，定时确认连接还在。聊天室（chatRoom.js）和私聊（friends.js）共用。

/** 断线后等多久再连（毫秒），一次比一次久，免得服务器出问题时大家一起猛连 */
const RETRY = [1000, 2000, 5000, 10_000, 30_000, 60_000, 120_000];
/** 每隔这么久问一次连接还在不在。手机切换网络时，连接断了浏览器也不一定知道 */
const PING_MS = 40_000;

/**
 * @param {{url:string, onMessage:(msg:object)=>void, onConnecting?:()=>void, onLost?:()=>void, WebSocketImpl?:typeof WebSocket}} opts
 *   onConnecting：开始一次新的连接；onLost：断开了，过一会儿会自动再连
 */
export function createLiveSocket({ url, onMessage, onConnecting, onLost, WebSocketImpl = globalThis.WebSocket }) {
  let ws = null,
    tries = 0,
    retryTimer = 0,
    pingTimer = 0,
    waiting = false, // 发了 ping，还没收到 pong
    down = false,
    disposed = false;

  function connect() {
    clearTimeout(retryTimer);
    drop();
    down = false;
    waiting = false;
    onConnecting?.();
    const mine = (ws = new WebSocketImpl(url));
    mine.addEventListener('message', ({ data }) => {
      if (mine !== ws) return;
      tries = 0;
      waiting = false;
      if (data !== 'pong') onMessage(JSON.parse(data));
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
    down = true;
    const wait = RETRY[Math.min(tries++, RETRY.length - 1)];
    retryTimer = setTimeout(connect, wait * (0.75 + Math.random() / 2));
    onLost?.();
  }
  /** 网络恢复或切回这个网页时马上重连，不等倒计时 */
  const wake = () => {
    if (down && !document.hidden) connect();
  };
  globalThis.addEventListener?.('online', wake);
  globalThis.document?.addEventListener('visibilitychange', wake);
  connect();

  return {
    send: (msg) => ws.send(JSON.stringify(msg)),
    reconnect() {
      tries = 0;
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
