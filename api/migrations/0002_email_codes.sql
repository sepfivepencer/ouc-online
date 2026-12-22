-- 邮箱验证码：每发一封记一行，满一天后删掉。邮箱和 IP 都只存带密钥的哈希，用来数发了几封、核对是不是同一个人
CREATE TABLE email_codes (
  id INTEGER PRIMARY KEY,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
CREATE INDEX email_codes_email ON email_codes(email_hash, sent_at);
CREATE INDEX email_codes_sent ON email_codes(sent_at);
