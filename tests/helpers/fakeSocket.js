/** 冒充浏览器的 WebSocket：sockets 里能拿到建过的每一个，get 是服务器发来一条 */
export function fakeSockets() {
  const sockets = [];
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
  return { sockets, FakeSocket };
}
