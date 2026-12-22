// 收件箱：每个用户一个 Durable Object，连着这个人开着的所有网页。有新私聊或好友变化时，从这里推过去。
// 和聊天室的房间一样用「休眠」接口，没消息时不计时长。自己不存东西，消息都在 D1。
import { currentUser } from './auth.js';
import { HttpError } from './http.js';

export async function joinInbox(request, env) {
  if (request.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, '这个地址只用来接收私聊');
  // 和聊天室一样：浏览器不对 WebSocket 做跨域检查，要自己核对来源
  if (request.headers.get('Origin') !== env.SITE) throw new HttpError(403, '这个接口只给 gtaschool.tech 使用');
  if (!env.INBOXES) throw new HttpError(503, '私聊还没开通');
  const user = await currentUser(request, env.DB);
  if (!user) throw new HttpError(401, '请先登录');
  if (env.WRITE_LIMITER && !(await env.WRITE_LIMITER.limit({ key: `inbox:${user.id}` })).success)
    throw new HttpError(429, '连接得太频繁了，请过一分钟再试');
  return env.INBOXES.get(env.INBOXES.idFromName(user.id)).fetch('https://inbox/', {
    headers: { Upgrade: 'websocket' },
  });
}

export class Inbox {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** 只有 Worker 能叫到这里：WebSocket 是主人的网页要连上来，POST 是有东西要推给主人 */
  async fetch(request) {
    if (request.method === 'POST') {
      this.push(await request.text());
      return new Response(null, { status: 204 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.join(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  join(ws) {
    this.ctx.acceptWebSocket(ws);
    ws.send('{"type":"hello"}');
  }
  push(text) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
      } catch {
        // 刚好断开了；下次打开网页会重新读
      }
    }
  }

  // 前端除了 ping 不会发别的，收到就是有人在乱发
  webSocketMessage(ws) {
    ws.close(1008, '这里只收不发');
  }
  webSocketClose(ws) {
    ws.close(1000);
  }
  webSocketError() {}
}
