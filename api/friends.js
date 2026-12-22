// 好友和私聊。消息存在 D1；要马上送到对方的网页，就通知对方的「收件箱」（inbox.js），对方在哪所学校都能收到。
import { now, writer } from './auth.js';
import { HttpError, json, noContent, readJson } from './http.js';
import { cleanText } from './room.js';

/** 每两个人之间留最近多少条私聊 */
export const KEEP_DIRECT = 200;
/** 好友加上还没答应的申请，最多多少个 */
export const MAX_FRIENDS = 200;

/** 两个人在 friendships 里的那一行：编号小的是 a */
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const relation = (db, me, other) =>
  db
    .prepare('SELECT status, actor FROM friendships WHERE a = ? AND b = ?')
    .bind(...pair(me, other))
    .first();

/** 通知这些人开着的网页。送不到也不要紧，消息已经存好了，下次打开会看到 */
async function notify(env, users, data) {
  const body = JSON.stringify(data);
  const sent = users.map((id) =>
    env.INBOXES.get(env.INBOXES.idFromName(id)).fetch('https://inbox/', { method: 'POST', body }),
  );
  for (const r of await Promise.allSettled(sent)) if (r.status === 'rejected') console.error('通知没送到', r.reason);
}

/** 好友、想加我的人、我想加的人。被拒绝的两边都看不到 */
export async function getFriends(request, env) {
  const me = (await writer(request, env, 'read')).id;
  const { results } = await env.DB.prepare(
    `SELECT f.status, f.actor, u.id, u.nickname AS name,
       (SELECT count(*) FROM direct_messages m WHERE m.a = f.a AND m.b = f.b AND m.sender <> ?
          AND m.id > CASE WHEN f.a = ? THEN f.a_read ELSE f.b_read END) AS unread,
       (SELECT max(id) FROM direct_messages m WHERE m.a = f.a AND m.b = f.b) AS latest
     FROM friendships f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
     WHERE (f.a = ? OR f.b = ?) AND f.status <> 'blocked'
     ORDER BY latest DESC, u.nickname`,
  )
    .bind(me, me, me, me, me)
    .all();
  const who = ({ id, name }) => ({ id, name });
  return json({
    friends: results.filter((r) => r.status === 'friends').map((r) => ({ ...who(r), unread: r.unread })),
    asks: results.filter((r) => r.status === 'asked' && r.actor !== me).map(who),
    asked: results.filter((r) => r.status === 'asked' && r.actor === me).map(who),
  });
}

/** 加好友。对方已经想加我的话，就是答应 */
export async function putFriend(request, env, other) {
  const me = await writer(request, env, 'friend');
  if (other === me.id) throw new HttpError(400, '不能加自己');
  if (!me.nickname) throw new HttpError(403, '先起个昵称再加好友');
  const db = env.DB;
  const found = await relation(db, me.id, other);
  if (found?.status === 'friends') return json({ status: 'friends' });
  if (found?.status === 'asked' && found.actor === other) {
    await db
      .prepare("UPDATE friendships SET status = 'friends' WHERE a = ? AND b = ? AND status = 'asked' AND actor = ?")
      .bind(...pair(me.id, other), other)
      .run();
    await notify(env, [me.id, other], { type: 'friends' });
    return json({ status: 'friends' });
  }
  // 被对方拒绝或删除过：申请不会送到，但是不告诉 TA
  if (found && found.actor !== me.id) return json({ status: 'asked' });
  if (me.mutedUntil > now()) throw new HttpError(403, '你被管理员禁言了，暂时不能加好友');
  if (!(await db.prepare('SELECT 1 FROM users WHERE id = ? AND nickname IS NOT NULL').bind(other).first()))
    throw new HttpError(404, '找不到这个人');
  const { n } = await db
    .prepare("SELECT count(*) AS n FROM friendships WHERE (a = ? OR b = ?) AND status <> 'blocked'")
    .bind(me.id, me.id)
    .first();
  if (n >= MAX_FRIENDS) throw new HttpError(400, `好友和申请最多 ${MAX_FRIENDS} 个`);
  // 两个人同时加对方时，后到的那一次什么也不改，对方那边会看到申请
  await db
    .prepare(
      `INSERT INTO friendships (a, b, status, actor) VALUES (?, ?, 'asked', ?)
       ON CONFLICT (a, b) DO UPDATE SET status = 'asked' WHERE status = 'blocked' AND actor = excluded.actor`,
    )
    .bind(...pair(me.id, other), me.id)
    .run();
  await notify(env, [me.id, other], { type: 'friends' });
  return json({ status: 'asked' });
}

/** 取消申请、拒绝申请或删除好友。后两种对方不能再加我，除非我去加 TA；聊天记录一起删 */
export async function deleteFriend(request, env, other) {
  const me = (await writer(request, env, 'friend')).id;
  const found = await relation(env.DB, me, other);
  if (!found || found.status === 'blocked') return noContent();
  const key = pair(me, other);
  if (found.status === 'asked' && found.actor === me)
    await env.DB.prepare('DELETE FROM friendships WHERE a = ? AND b = ?')
      .bind(...key)
      .run();
  else
    await env.DB.batch([
      env.DB.prepare("UPDATE friendships SET status = 'blocked', actor = ? WHERE a = ? AND b = ?").bind(me, ...key),
      env.DB.prepare('DELETE FROM direct_messages WHERE a = ? AND b = ?').bind(...key),
    ]);
  await notify(env, [me, other], { type: 'friends' });
  return noContent();
}

async function mustBeFriends(db, me, other) {
  if ((await relation(db, me, other))?.status !== 'friends') throw new HttpError(403, '你们还不是好友');
}

export async function getMessages(request, env, other) {
  const me = (await writer(request, env, 'read')).id;
  await mustBeFriends(env.DB, me, other);
  const { results } = await env.DB.prepare(
    'SELECT id, sender AS user, text, sent_at AS at FROM direct_messages WHERE a = ? AND b = ? ORDER BY id DESC LIMIT ?',
  )
    .bind(...pair(me, other), KEEP_DIRECT)
    .all();
  return json({ messages: results.reverse() });
}

export async function postMessage(request, env, other) {
  const me = (await writer(request, env, 'direct')).id;
  const text = cleanText((await readJson(request))?.text);
  if (!text) throw new HttpError(400, '消息是空的');
  await mustBeFriends(env.DB, me, other);
  const key = pair(me, other),
    at = Date.now();
  const { id } = await env.DB.prepare(
    'INSERT INTO direct_messages (a, b, sender, text, sent_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
  )
    .bind(...key, me, text, at)
    .first();
  // 每隔一阵清一次旧消息，不用每条都清
  if (id % 20 === 0)
    await env.DB.prepare(
      'DELETE FROM direct_messages WHERE a = ? AND b = ? AND id <= (SELECT id FROM direct_messages WHERE a = ? AND b = ? ORDER BY id DESC LIMIT 1 OFFSET ?)',
    )
      .bind(...key, ...key, KEEP_DIRECT)
      .run();
  const message = { id, user: me, text, at };
  // 自己的收件箱也通知：我在别的设备上开着的话，那边也要看到
  await notify(env, [me, other], { type: 'direct', between: [me, other], message });
  return json({ message });
}

/** 记下读到哪一条，只往后不往前 */
export async function putRead(request, env, other) {
  const me = (await writer(request, env, 'mark')).id;
  const { id } = (await readJson(request)) ?? {};
  if (!Number.isSafeInteger(id)) throw new HttpError(400, '消息编号不对');
  const column = me < other ? 'a_read' : 'b_read';
  await env.DB.prepare(
    `UPDATE friendships SET ${column} = ? WHERE a = ? AND b = ? AND status = 'friends' AND ${column} < ?`,
  )
    .bind(id, ...pair(me, other), id)
    .run();
  return noContent();
}
