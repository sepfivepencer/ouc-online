// 邮箱验证码登录：发 6 位数字到邮箱，填对了就登录。发信用 Resend（免费版每天 100 封）。
// 发信接口谁都能调，所以限得很紧：防止有人拿它骚扰别人的邮箱，或者把当天的额度刷光。
import { createSession, findOrCreateUser, now, sessionCookie } from './auth.js';
import { HttpError, hmac, json, readJson } from './http.js';

/** 验证码多久过期（秒），每个最多猜几次 */
const CODE_TTL = 600,
  MAX_ATTEMPTS = 5;
/** 同一个邮箱两封之间至少隔多久（秒） */
const RESEND_AFTER = 60;
/** 一天最多发几封：同一个邮箱、同一个 IP（校园网很多人共用，不能太少）、所有人加起来（给免费额度留一点余量） */
export const DAILY = { email: 5, ip: 30, all: 95 };
const DAY = 86400;

/** 统一成小写再认人。只收常见写法，逗号、尖括号之类能夹带第二个收件人的一律不要 */
export function readEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email))
    throw new HttpError(400, '邮箱地址好像不对，请检查一下');
  return email;
}

/** 均匀的 6 位数字：超出整百万倍数的部分重抽，不然小的数字会更常出现 */
function randomCode() {
  const limit = 2 ** 32 - (2 ** 32 % 1_000_000);
  let n;
  do {
    [n] = crypto.getRandomValues(new Uint32Array(1));
  } while (n >= limit);
  return String(n % 1_000_000).padStart(6, '0');
}

function checkConfigured(env) {
  if (!env.EMAIL_KEY || !env.RESEND_API_KEY || !env.MAIL_FROM)
    throw new HttpError(503, '邮箱登录还没有开通，请先用 GitHub 登录');
}

export async function sendCode(request, env, fetchImpl) {
  checkConfigured(env);
  const email = readEmail((await readJson(request))?.email);
  const emailHash = await hmac(env.EMAIL_KEY, `email:${email}`);
  const ipHash = await hmac(env.EMAIL_KEY, `ip:${request.headers.get('CF-Connecting-IP') ?? ''}`);
  const t = now();
  await env.DB.prepare('DELETE FROM email_codes WHERE sent_at <= ?')
    .bind(t - DAY)
    .run();
  const sent = await env.DB.prepare(
    `SELECT count(*) AS everyone, coalesce(sum(ip_hash = ?), 0) AS ip,
    coalesce(sum(email_hash = ?), 0) AS email, max(CASE WHEN email_hash = ? THEN sent_at END) AS last FROM email_codes`,
  )
    .bind(ipHash, emailHash, emailHash)
    .first();
  if (sent.last > t - RESEND_AFTER) throw new HttpError(429, `刚刚发过了，请等 ${sent.last + RESEND_AFTER - t} 秒再试`);
  if (sent.email >= DAILY.email || sent.ip >= DAILY.ip)
    throw new HttpError(429, '今天要的验证码太多了，请明天再试，或者用 GitHub 登录');
  if (sent.everyone >= DAILY.all) throw new HttpError(429, '今天的验证码发完了，请明天再试，或者用 GitHub 登录');

  const code = randomCode();
  // 先记下再发，同时来很多请求时也不会超发
  const { id } = await env.DB.prepare(
    'INSERT INTO email_codes (email_hash, ip_hash, code_hash, sent_at) VALUES (?, ?, ?, ?) RETURNING id',
  )
    .bind(emailHash, ipHash, await hmac(env.EMAIL_KEY, `code:${email}:${code}`), t)
    .first();
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [email],
        subject: `${code} 是你的登录验证码`,
        text: `你的 gtaschool.tech 登录验证码是 ${code}，10 分钟内有效。\n\n如果不是你本人在登录，不用理会这封邮件，也不要把验证码告诉别人。`,
      }),
    });
    if (!res.ok) throw new Error(`Resend: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  } catch (err) {
    console.error('验证码没有发出去', err);
    await env.DB.prepare('DELETE FROM email_codes WHERE id = ?').bind(id).run(); // 没发出去的不算次数
    throw new HttpError(502, '邮件没有发出去，请稍后再试，或者用 GitHub 登录');
  }
  return json({ ok: true });
}

export async function verifyCode(request, env) {
  checkConfigured(env);
  const body = await readJson(request);
  const email = readEmail(body?.email),
    code = String(body?.code ?? '').trim();
  const emailHash = await hmac(env.EMAIL_KEY, `email:${email}`);
  // 只认最新的一封。先把次数加一再核对，同时发很多请求也不能多猜
  const row = await env.DB.prepare(
    `UPDATE email_codes SET attempts = attempts + 1
    WHERE id = (SELECT id FROM email_codes WHERE email_hash = ? ORDER BY sent_at DESC, id DESC LIMIT 1) AND attempts < ? AND sent_at > ? AND code_hash <> ''
    RETURNING id, code_hash`,
  )
    .bind(emailHash, MAX_ATTEMPTS, now() - CODE_TTL)
    .first();
  if (!row) throw new HttpError(400, '验证码过期了，或者错了太多次，请重新发送');
  if (row.code_hash !== (await hmac(env.EMAIL_KEY, `code:${email}:${code}`)))
    throw new HttpError(400, '验证码不对，请再看一下邮件');
  await env.DB.prepare("UPDATE email_codes SET code_hash = '' WHERE id = ?").bind(row.id).run(); // 用过就作废；行留着，继续算当天的次数

  // 名字不能带出邮箱，随便起一个
  const userId = await findOrCreateUser(env.DB, 'email', emailHash, `同学 ${randomCode().slice(-4)}`);
  const res = json({ ok: true });
  res.headers.append('Set-Cookie', sessionCookie(await createSession(env.DB, userId)));
  return res;
}
