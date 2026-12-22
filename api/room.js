// 学校聊天室。每所学校一个房间，房间是一个 Durable Object：连着所有在这所学校里的人，把一个人说的话转发给其他人。
// 消息存在 D1（表在 migrations/0003_chat.sql）。最后一个人离开几分钟后，这一轮的消息全部清掉。
import { currentUser, now } from './auth.js';
import { HttpError } from './http.js';

/** 房间空了多久（毫秒）才清空。留几分钟，免得只剩一个人时刷新网页或断一下网，消息就没了 */
export const EMPTY_FOR = 5 * 60_000;
/** 一轮里留最近多少条消息；进房间时先看到最后多少条 */
export const KEEP = 200;
const SHOW = 50;
/** 一条消息最多多少个字 */
export const MAX_TEXT = 200;
/** 几个人举报后自动删除 */
export const REPORTS_TO_REMOVE = 3;
/** 禁言多久（秒） */
const MUTE = 7 * 86400;
/** 每 10 秒：一个人最多说几句；一个连接最多发几次请求，超过就断开 */
const WINDOW = 10_000;
const MAX_SAY = 5;
const MAX_FRAMES = 30;
/** 前端能让房间做的事，对应 Room 里同名的方法 */
const ACTIONS = ['say', 'report', 'remove', 'mute'];

/** 换行和看不见的控制字符换成空格；表情里用来连接的字符要留着 */
export const cleanText = (text) =>
  typeof text === 'string'
    ? [
        ...text
          .replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      ]
        .slice(0, MAX_TEXT)
        .join('')
    : '';

/**
 * 进房间：核对来源、查出是谁，再交给这所学校的房间。没登录也能进，只能看。
 * @param {string} roomId 学校的 OSM 编号，例如 r7469216。同一个编号永远是同一个房间
 */
export async function joinRoom(request, env, roomId) {
  if (request.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, '这个地址只用来连接聊天室');
  // 浏览器不对 WebSocket 做跨域检查，别的网站也能带着用户的 Cookie 连过来，所以要自己核对
  if (request.headers.get('Origin') !== env.SITE) throw new HttpError(403, '这个接口只给 gtaschool.tech 使用');
  if (!env.ROOMS) throw new HttpError(503, '聊天室还没开通');
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (env.WRITE_LIMITER && !(await env.WRITE_LIMITER.limit({ key: `join:${ip}` })).success)
    throw new HttpError(429, '连接得太频繁了，请过一分钟再试');
  const user = await currentUser(request, env.DB);
  const person = user
    ? { id: user.id, name: user.nickname, mutedUntil: user.mutedUntil, admin: await isAdmin(env, user.id) }
    : {};
  const room = env.ROOMS.get(env.ROOMS.idFromName(roomId));
  return room.fetch('https://room/', {
    headers: { Upgrade: 'websocket', 'X-Person': encodeURIComponent(JSON.stringify({ ...person, room: roomId })) },
  });
}

/** 管理员按 GitHub 编号认，写在 wrangler.toml 里；编号不会变，也没法冒充 */
async function isAdmin(env, userId) {
  const admins = (env.ADMIN_GITHUB_IDS ?? '').split(',').map((s) => s.trim());
  const { results } = await env.DB.prepare("SELECT subject FROM identities WHERE user_id = ? AND provider = 'github'")
    .bind(userId)
    .all();
  return results.some((r) => admins.includes(r.subject));
}

/**
 * 房间。用的是「休眠」接口：没人说话时程序可以从内存里撤走，连接不断，也不计时长。
 * 所以每个人是谁要存在连接上（attachment），不能只放在变量里。
 * @typedef {{room:string, id?:string, name?:string|null, admin?:boolean, mutedUntil?:number}} Person 没登录时只有 room
 */
export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    /** 最近的发送时间，用来限速。休眠后会清空，那时早就过了 10 秒 */
    this.times = new Map();
    // 前端定时发 ping 确认连接还在，由系统直接回答，不用叫醒房间
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    await this.join(server, JSON.parse(decodeURIComponent(request.headers.get('X-Person'))));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** @param {WebSocket} ws @param {Person} person */
  async join(ws, person) {
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment(person);
    try {
      const messages = await this.recent(person);
      const { id = null, name = null, admin = false } = person;
      send(ws, { type: 'hello', me: id && { id, name, admin }, messages, ...this.people() });
    } catch (err) {
      console.error('进聊天室失败', err);
      ws.close(1011, '读不到消息');
      return;
    }
    this.broadcast({ type: 'people', ...this.people() }, ws);
  }

  async webSocketMessage(ws, data) {
    if (this.tooFast(ws, MAX_FRAMES)) return ws.close(1008, '请求太频繁');
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    const person = ws.deserializeAttachment();
    if (!ACTIONS.includes(msg?.type)) return;
    try {
      if (!person.id) throw new HttpError(401, '请先登录');
      await this[msg.type](person, msg);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('聊天室', msg.type, err);
      send(ws, {
        type: 'error',
        of: msg.type,
        text: err instanceof HttpError ? err.message : '没有成功，请再试一次',
      });
    }
  }

  webSocketClose(ws) {
    ws.close(1000); // 对方先说了再见，这边也要回一声，不然浏览器会一直等到超时
    return this.gone(ws);
  }
  webSocketError(ws) {
    return this.gone(ws);
  }
  async gone(ws) {
    this.broadcast({ type: 'people', ...this.people(ws) }, ws);
    if (this.ctx.getWebSockets().some((other) => other !== ws)) return;
    // 最后一个人走了：定个闹钟。闹钟存在 Cloudflare，程序不在内存里也会响；再定一次会换掉之前的
    await this.ctx.storage.put('room', ws.deserializeAttachment().room);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_FOR);
  }
  /** 闹钟响了。这期间有人回来过、现在还在的话就不清，等 TA 走的时候会重新定 */
  async alarm() {
    if (this.ctx.getWebSockets().length) return;
    await this.erase('room_id = ?', await this.ctx.storage.get('room'));
  }

  async say(person, { text }) {
    if (!person.name) throw new HttpError(403, '先起个昵称再发言');
    if (person.mutedUntil > now()) {
      const days = Math.ceil((person.mutedUntil - now()) / 86400);
      throw new HttpError(403, `你被管理员禁言了，还剩 ${days} 天`);
    }
    const clean = cleanText(text);
    if (!clean) return;
    if (this.tooFast(person.id, MAX_SAY)) throw new HttpError(429, '说得太快了，歇几秒再发');
    const at = Date.now();
    const { id } = await this.env.DB.prepare(
      'INSERT INTO chat_messages (room_id, user_id, text, sent_at) VALUES (?, ?, ?, ?) RETURNING id',
    )
      .bind(person.room, person.id, clean, at)
      .first();
    this.broadcast({ type: 'said', message: { id, user: person.id, name: person.name, text: clean, at } });
    // 每隔一阵清一次旧消息，不用每条都清
    if (id % 20 === 0) await this.trim(person.room);
  }

  /** 举报的人够多就自动删除；没到时告诉在场的管理员 */
  async report(person, { id }) {
    const db = this.env.DB;
    await db
      .prepare(
        'INSERT OR IGNORE INTO chat_reports (message_id, user_id) SELECT id, ? FROM chat_messages WHERE id = ? AND room_id = ? AND user_id <> ?',
      )
      .bind(person.id, messageId(id), person.room, person.id)
      .run();
    const { n } = await db.prepare('SELECT count(*) AS n FROM chat_reports WHERE message_id = ?').bind(id).first();
    if (n >= REPORTS_TO_REMOVE) await this.erase('id = ? AND room_id = ?', id, person.room);
    else if (n) this.broadcast({ type: 'reported', id, reports: n }, null, (p) => p.admin);
  }

  /** 撤回自己的消息；管理员可以删除任何人的 */
  async remove(person, { id }) {
    if (person.admin) await this.erase('id = ? AND room_id = ?', messageId(id), person.room);
    else await this.erase('id = ? AND room_id = ? AND user_id = ?', messageId(id), person.room, person.id);
  }

  /** 管理员：禁言这条消息的作者，并删掉 TA 在所有学校说过的话 */
  async mute(person, { id }) {
    if (!person.admin) throw new HttpError(403, '只有管理员可以禁言');
    const db = this.env.DB;
    const target = await db
      .prepare('SELECT user_id FROM chat_messages WHERE id = ? AND room_id = ?')
      .bind(messageId(id), person.room)
      .first();
    if (!target) throw new HttpError(404, '这条消息已经不在了');
    if (target.user_id === person.id) throw new HttpError(400, '不能禁言自己');
    const mutedUntil = now() + MUTE;
    await db.prepare('UPDATE users SET muted_until = ? WHERE id = ?').bind(mutedUntil, target.user_id).run();
    for (const ws of this.ctx.getWebSockets()) {
      const p = ws.deserializeAttachment();
      if (p.id === target.user_id) ws.serializeAttachment({ ...p, mutedUntil });
    }
    await this.erase('user_id = ?', target.user_id);
  }

  /** @param {string} where 固定的条件，值一律用 ? 传 */
  async erase(where, ...values) {
    const { results } = await this.env.DB.prepare(`DELETE FROM chat_messages WHERE ${where} RETURNING id`)
      .bind(...values)
      .all();
    if (results.length) this.broadcast({ type: 'removed', ids: results.map((r) => r.id) });
  }

  async trim(room) {
    await this.env.DB.prepare(
      'DELETE FROM chat_messages WHERE room_id = ? AND id <= (SELECT id FROM chat_messages WHERE room_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)',
    )
      .bind(room, room, KEEP)
      .run();
  }

  /** 最近的消息，旧的在前。被举报的次数只给管理员看 */
  async recent({ room, admin }) {
    const { results } = await this.env.DB.prepare(
      `SELECT m.id, m.user_id AS user, u.nickname AS name, m.text, m.sent_at AS at,
         (SELECT count(*) FROM chat_reports r WHERE r.message_id = m.id) AS reports
       FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ?`,
    )
      .bind(room, SHOW)
      .all();
    return results.reverse().map(({ reports, ...m }) => (admin && reports ? { ...m, reports } : m));
  }

  /** 在线的人：开着几个网页也只算一个。没登录或没起昵称的只算人数 @param {WebSocket} [leaving] 正在断开的 */
  people(leaving) {
    const online = new Map();
    let guests = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === leaving) continue;
      const { id, name } = ws.deserializeAttachment() ?? {};
      if (id && name) online.set(id, name);
      else guests++;
    }
    return { online: [...online].map(([id, name]) => ({ id, name })), guests };
  }

  /** @param {WebSocket|null} [except] @param {(p:Person)=>boolean} [filter] */
  broadcast(data, except = null, filter = () => true) {
    const text = JSON.stringify(data);
    for (const ws of this.ctx.getWebSockets())
      if (ws !== except && filter(ws.deserializeAttachment() ?? {})) sendText(ws, text);
  }

  /** 10 秒内是不是超过了 max 次。key：用户编号，或者一个连接 */
  tooFast(key, max) {
    const t = Date.now();
    for (const [k, list] of this.times) if (list.at(-1) < t - WINDOW) this.times.delete(k);
    const list = (this.times.get(key) ?? []).filter((x) => x > t - WINDOW);
    if (list.length >= max) return true;
    this.times.set(key, [...list, t]);
    return false;
  }
}

function messageId(id) {
  if (!Number.isSafeInteger(id)) throw new HttpError(400, '消息编号不对');
  return id;
}

const send = (ws, data) => sendText(ws, JSON.stringify(data));
/** 对方可能刚好断开了，不影响发给其他人 */
function sendText(ws, text) {
  try {
    ws.send(text);
  } catch {
    // 断开的连接由 webSocketClose 处理
  }
}
