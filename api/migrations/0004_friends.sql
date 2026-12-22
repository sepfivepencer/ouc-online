-- 好友。两个人之间只有一行：a 是编号较小的那个人，谁先加谁看 actor
--   asked：actor 想加对方，对方还没答应；friends：已经是好友；blocked：actor 拒绝或删除了对方，对方不能再加
CREATE TABLE friendships (
  a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('asked', 'friends', 'blocked')),
  actor TEXT NOT NULL,
  -- 各自读到哪一条私聊
  a_read INTEGER NOT NULL DEFAULT 0,
  b_read INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
CREATE INDEX friendships_b ON friendships(b);

-- 私聊，每两个人之间只留最近 200 条。好友这一行没了（例如有人删了账号），消息跟着删
CREATE TABLE direct_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  FOREIGN KEY (a, b) REFERENCES friendships(a, b) ON DELETE CASCADE
);
CREATE INDEX direct_messages_pair ON direct_messages(a, b, id);
