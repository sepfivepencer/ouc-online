-- 昵称：聊天室里别人看到的名字，由用户自己起。没起之前是 NULL，不能发言，免得把 GitHub 用户名直接公开
ALTER TABLE users ADD COLUMN nickname TEXT;
-- 不分大小写也不能重名，免得有人冒充别人
CREATE UNIQUE INDEX users_nickname ON users(nickname COLLATE NOCASE);
-- 禁言到什么时候（秒），0 表示没有禁言
ALTER TABLE users ADD COLUMN muted_until INTEGER NOT NULL DEFAULT 0;

-- 学校聊天室的消息，每所学校只留最近 200 条。room_id 是学校的 OSM 编号（例如 r7469216），和 visits.school_id 不同：
-- 内置的清华叫 tsinghua，搜索出来的清华叫 r7469216，按 OSM 编号才会进同一个房间。昵称不存在这里，读的时候查 users，改了昵称旧消息也跟着变
CREATE TABLE chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX chat_messages_room ON chat_messages(room_id, id);
CREATE INDEX chat_messages_user ON chat_messages(user_id);

-- 举报：同一个人对同一条消息只算一次
CREATE TABLE chat_reports (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX chat_reports_user ON chat_reports(user_id);
