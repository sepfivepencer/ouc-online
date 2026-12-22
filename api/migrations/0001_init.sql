-- 用户。name 只在自己的页面上显示；avatar 是角色的 10 个字符（src/app/character/avatar.js 的 encodeAvatar）
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  avatar TEXT,
  created_at INTEGER NOT NULL
);

-- 登录方式。一个用户可以有几种（以后加邮箱验证码时只多一行），subject 是对方给的编号
CREATE TABLE identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user ON identities(user_id);

-- 登录状态。只存凭证的哈希：数据库泄露了，也没法拿它冒充用户
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- 去过的学校
CREATE TABLE visits (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  visited_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, school_id)
);
