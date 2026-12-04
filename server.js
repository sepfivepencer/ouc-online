// 海大西海岸 · 3D 数字校园 —— 零依赖后端（Node 22+，内置 node:sqlite）
// 前端在 web/，`npm run build` 打包到 dist/，由本服务托管。
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'dist');
if (!fs.existsSync(path.join(PUBLIC_DIR, 'index.html'))) {
  console.error('找不到 dist/index.html：请先运行 `npm install && npm run build`。');
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'ouc.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2f7dd1',
  bio TEXT NOT NULL DEFAULT '',
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board TEXT NOT NULL,
  place TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  place TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  images TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  review_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game TEXT NOT NULL,
  score INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`);

const BOARDS = [
  { id: 'life', name: '校园生活', icon: '🏫' },
  { id: 'study', name: '学习交流', icon: '📚' },
  { id: 'market', name: '二手市场', icon: '🛒' },
  { id: 'lost', name: '失物招领', icon: '🔎' },
  { id: 'wall', name: '表白墙', icon: '💌' },
  { id: 'food', name: '食堂美食', icon: '🍜' },
  { id: 'help', name: '求助问答', icon: '🙋' },
];
const BOARD_IDS = new Set(BOARDS.map(b => b.id));
// 地点 = 3D 校园里的建筑 id，和前端共用 web/src/data/campusData.js，启动时加载
const PLACE_IDS = new Set();
// 旧版像素地图的地点 id -> 3D 建筑 id（启动时迁移数据库里的旧数据）
const LEGACY_PLACES = {
  gate: 'east-gate', admin: 'learning-complex', library: 'learning-complex', teach1: 'public-teaching',
  teach2: 'humanities-bldg', lab: 'comprehensive-lab', canteen: 'wanghai-canteen', dorm: 'wanghai-dorm',
  gym: 'sports-center', field: 'stadium', beach: 'research-pier', lake: 'haohai-plaza',
};

// ---------- 工具函数 ----------
const now = () => Date.now();
function hashPass(pass, salt) {
  return crypto.scryptSync(pass, salt, 32).toString('hex');
}
function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(body);
}
class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };
function str(v, name, min, max) {
  if (typeof v !== 'string') fail(400, `${name}不能为空`);
  const s = v.trim();
  if (s.length < min) fail(400, `${name}至少 ${min} 个字`);
  if (s.length > max) fail(400, `${name}不能超过 ${max} 个字`);
  return s;
}
async function readJson(req, limit = 3 * 1024 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail(413, '提交内容太大');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'JSON 格式错误'); }
}
function publicUser(u) {
  return u && { id: u.id, username: u.username, nickname: u.nickname, color: u.color, bio: u.bio, is_admin: !!u.is_admin, created_at: u.created_at };
}
function currentUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token) || null;
}
const need = (u) => u || fail(401, '请先登录');
const needAdmin = (u) => { need(u); if (!u.is_admin) fail(403, '需要管理员权限'); return u; };

// ---------- 在线状态（内存） ----------
const presence = new Map(); // userId -> {x,y,nickname,color,t}
function onlineList() {
  const cutoff = now() - 15000;
  const out = [];
  for (const [id, p] of presence) {
    if (p.t < cutoff) presence.delete(id); else out.push({ id, ...p });
  }
  return out;
}

// ---------- 路由 ----------
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

route('GET', '/api/meta', () => ({ boards: BOARDS }));

route('POST', '/api/register', async (req) => {
  const b = await readJson(req);
  const username = str(b.username, '用户名', 3, 20);
  if (!/^[a-zA-Z0-9_]+$/.test(username)) fail(400, '用户名只能包含字母、数字和下划线');
  const nickname = str(b.nickname || username, '昵称', 1, 16);
  const password = str(b.password, '密码', 6, 64);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, '用户名已被注册');
  const salt = crypto.randomBytes(16).toString('hex');
  const isFirst = !db.prepare('SELECT 1 FROM users LIMIT 1').get();
  const palette = ['#2f7dd1', '#1aa39a', '#e2733a', '#8e5bd8', '#d6455d', '#3c9a4a', '#c79a1e'];
  const color = palette[Math.floor(Math.random() * palette.length)];
  const r = db.prepare('INSERT INTO users (username, nickname, pass_hash, salt, color, is_admin, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(username, nickname, hashPass(password, salt), salt, color, isFirst ? 1 : 0, now());
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)').run(token, r.lastInsertRowid, now());
  return { token, user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid)) };
});

route('POST', '/api/login', async (req) => {
  const b = await readJson(req);
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(b.username || '').trim());
  if (!u || hashPass(String(b.password || ''), u.salt) !== u.pass_hash) fail(401, '用户名或密码错误');
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)').run(token, u.id, now());
  return { token, user: publicUser(u) };
});

route('POST', '/api/logout', (req) => {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) db.prepare('DELETE FROM sessions WHERE token = ?').run(h.slice(7));
  return { ok: true };
});

route('GET', '/api/me', (req, u) => ({ user: publicUser(u) }));

route('PATCH', '/api/me', async (req, u) => {
  need(u);
  const b = await readJson(req);
  const nickname = b.nickname !== undefined ? str(b.nickname, '昵称', 1, 16) : u.nickname;
  const bio = b.bio !== undefined ? String(b.bio).slice(0, 120) : u.bio;
  const color = /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : u.color;
  db.prepare('UPDATE users SET nickname = ?, bio = ?, color = ? WHERE id = ?').run(nickname, bio, color, u.id);
  return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
});

route('GET', '/api/users/:id', (req, u, p) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(p.id));
  if (!user) fail(404, '用户不存在');
  const posts = db.prepare(`SELECT id, board, title, created_at FROM posts WHERE user_id = ? ORDER BY id DESC LIMIT 30`).all(user.id);
  return { user: publicUser(user), posts };
});

const POST_SELECT = `
  SELECT p.*, u.nickname, u.color,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count
  FROM posts p JOIN users u ON u.id = p.user_id`;

route('GET', '/api/posts', (req, u, p, q) => {
  const where = []; const args = [];
  if (q.board && BOARD_IDS.has(q.board)) { where.push('p.board = ?'); args.push(q.board); }
  if (q.place && PLACE_IDS.has(q.place)) { where.push('p.place = ?'); args.push(q.place); }
  if (q.q) { where.push('(p.title LIKE ? OR p.body LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`); }
  const sort = q.sort === 'hot' ? 'like_count * 2 + comment_count DESC, p.id DESC' : 'p.pinned DESC, p.id DESC';
  const page = Math.max(1, Number(q.page) || 1);
  const rows = db.prepare(`${POST_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort} LIMIT 20 OFFSET ?`)
    .all(...args, (page - 1) * 20);
  return { posts: rows.map(r => ({ ...r, body: r.body.slice(0, 140) })) };
});

route('POST', '/api/posts', async (req, u) => {
  need(u);
  const b = await readJson(req);
  if (!BOARD_IDS.has(b.board)) fail(400, '请选择版块');
  const place = PLACE_IDS.has(b.place) ? b.place : null;
  const title = str(b.title, '标题', 2, 60);
  const body = str(b.body, '正文', 2, 5000);
  const r = db.prepare('INSERT INTO posts (user_id, board, place, title, body, created_at) VALUES (?,?,?,?,?,?)')
    .run(u.id, b.board, place, title, body, now());
  return { id: Number(r.lastInsertRowid) };
});

route('GET', '/api/posts/:id', (req, u, p) => {
  const post = db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(Number(p.id));
  if (!post) fail(404, '帖子不存在');
  const comments = db.prepare(`SELECT c.*, u.nickname, u.color FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.id`).all(post.id);
  const liked = u ? !!db.prepare('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(post.id, u.id) : false;
  return { post, comments, liked };
});

route('DELETE', '/api/posts/:id', (req, u, p) => {
  need(u);
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(p.id));
  if (!post) fail(404, '帖子不存在');
  if (post.user_id !== u.id && !u.is_admin) fail(403, '只能删除自己的帖子');
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  return { ok: true };
});

route('POST', '/api/posts/:id/pin', (req, u, p) => {
  needAdmin(u);
  db.prepare('UPDATE posts SET pinned = 1 - pinned WHERE id = ?').run(Number(p.id));
  return { ok: true };
});

route('POST', '/api/posts/:id/like', (req, u, p) => {
  need(u);
  const id = Number(p.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) fail(404, '帖子不存在');
  const has = db.prepare('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(id, u.id);
  if (has) db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(id, u.id);
  else db.prepare('INSERT INTO likes (post_id, user_id) VALUES (?,?)').run(id, u.id);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?').get(id);
  return { liked: !has, like_count: n };
});

route('POST', '/api/posts/:id/comments', async (req, u, p) => {
  need(u);
  const id = Number(p.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) fail(404, '帖子不存在');
  const b = await readJson(req);
  const body = str(b.body, '评论', 1, 1000);
  db.prepare('INSERT INTO comments (post_id, user_id, body, created_at) VALUES (?,?,?,?)').run(id, u.id, body, now());
  return { ok: true };
});

route('DELETE', '/api/comments/:id', (req, u, p) => {
  need(u);
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(p.id));
  if (!c) fail(404, '评论不存在');
  if (c.user_id !== u.id && !u.is_admin) fail(403, '只能删除自己的评论');
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  return { ok: true };
});

// ----- 校园活动 -----
const EVENT_SELECT = `SELECT e.*, u.nickname FROM events e JOIN users u ON u.id = e.user_id`;
const parseEvent = (e) => ({ ...e, images: JSON.parse(e.images) });

route('GET', '/api/events', (req, u, p, q) => {
  const from = Number(q.from) || 0, to = Number(q.to) || 8.64e15;
  const rows = db.prepare(`${EVENT_SELECT} WHERE e.status = 'approved' AND e.start_at BETWEEN ? AND ? ORDER BY e.start_at`).all(from, to);
  return { events: rows.map(parseEvent) };
});

route('GET', '/api/events/mine', (req, u) => {
  need(u);
  return { events: db.prepare(`${EVENT_SELECT} WHERE e.user_id = ? ORDER BY e.id DESC`).all(u.id).map(parseEvent) };
});

route('POST', '/api/events', async (req, u) => {
  need(u);
  const b = await readJson(req, 6 * 1024 * 1024);
  const title = str(b.title, '活动名称', 2, 40);
  const body = str(b.body, '活动介绍', 2, 2000);
  if (!PLACE_IDS.has(b.place)) fail(400, '请选择活动地点');
  const start = Number(b.start_at);
  if (!Number.isFinite(start) || start <= 0) fail(400, '请选择活动时间');
  const images = Array.isArray(b.images) ? b.images.slice(0, 3) : [];
  for (const img of images) {
    if (typeof img !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(img)) fail(400, '海报格式不支持');
    if (img.length > 1.5 * 1024 * 1024) fail(400, '单张海报不能超过约 1MB');
  }
  const r = db.prepare('INSERT INTO events (user_id, title, body, place, start_at, images, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(u.id, title, body, b.place, start, JSON.stringify(images), now());
  return { id: Number(r.lastInsertRowid), status: 'pending' };
});

route('GET', '/api/admin/events', (req, u, p, q) => {
  needAdmin(u);
  const status = ['pending', 'approved', 'rejected'].includes(q.status) ? q.status : 'pending';
  return { events: db.prepare(`${EVENT_SELECT} WHERE e.status = ? ORDER BY e.id DESC`).all(status).map(parseEvent) };
});

route('POST', '/api/admin/events/:id', async (req, u, p) => {
  needAdmin(u);
  const b = await readJson(req);
  if (!['approved', 'rejected', 'pending'].includes(b.status)) fail(400, '状态无效');
  db.prepare('UPDATE events SET status = ?, review_note = ? WHERE id = ?').run(b.status, String(b.note || '').slice(0, 200), Number(p.id));
  return { ok: true };
});

// ----- 小游戏排行榜 -----
route('POST', '/api/scores', async (req, u) => {
  need(u);
  const b = await readJson(req);
  const score = Math.floor(Number(b.score));
  if (b.game !== 'shell' || !Number.isFinite(score) || score < 0 || score > 100000) fail(400, '成绩无效');
  db.prepare('INSERT INTO scores (user_id, game, score, created_at) VALUES (?,?,?,?)').run(u.id, b.game, score, now());
  return { ok: true };
});
route('GET', '/api/scores', () => ({
  top: db.prepare(`SELECT u.nickname, u.color, MAX(s.score) AS score FROM scores s JOIN users u ON u.id = s.user_id
                   WHERE s.game = 'shell' GROUP BY s.user_id ORDER BY score DESC LIMIT 10`).all(),
}));

// ----- 在线 / 位置同步 -----
route('POST', '/api/presence', async (req, u) => {
  const b = await readJson(req);
  if (u) presence.set(u.id, { x: Number(b.x) || 0, y: Number(b.y) || 0, nickname: u.nickname, color: u.color, t: now() });
  return { online: onlineList() };
});

// ---------- HTTP 服务 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.json': 'application/json', '.woff2': 'font/woff2',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    try {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const data = await r.handler(req, currentUser(req), params, Object.fromEntries(url.searchParams));
        return send(res, 200, data);
      }
      return send(res, 404, { error: '接口不存在' });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: '服务器错误' });
    }
  }
  // 静态文件（SPA：未知路径返回 index.html）
  let file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC_DIR, 'index.html');
  // dist/assets/ 下是带哈希的打包文件，可以长期缓存；其余（index.html、图片）每次校验
  const cache = url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(file).pipe(res);
});

(async function start() {
  const { BUILDINGS } = await import('./web/src/data/campusData.js');
  BUILDINGS.forEach((b) => PLACE_IDS.add(b.id));
  for (const [oldId, newId] of Object.entries(LEGACY_PLACES)) {
    db.prepare('UPDATE posts SET place = ? WHERE place = ?').run(newId, oldId);
    db.prepare('UPDATE events SET place = ? WHERE place = ?').run(newId, oldId);
  }
  server.listen(PORT, () => console.log(`海大西海岸 · 3D 数字校园 已启动： http://localhost:${PORT}`));
})();
