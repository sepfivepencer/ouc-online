// 请求和响应的小工具：JSON、跳转、Cookie、随机串和哈希。

/** 带着状态码和给用户看的说明中断处理，由 core.js 变成 JSON 响应 */
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
export const noContent = () => new Response(null, { status: 204 });
export const redirect = (url) => new Response(null, { status: 302, headers: { Location: String(url) } });

/** 读 JSON 请求体；太大或不是 JSON 都报 400 */
export async function readJson(request, maxLength = 20_000) {
  const text = await request.text();
  if (text.length > maxLength) throw new HttpError(400, '内容太长');
  try { return JSON.parse(text); } catch { throw new HttpError(400, '不是 JSON'); }
}

/**
 * __Host- 前缀让浏览器保证：只走 HTTPS、只发给这个域名。HttpOnly：网页脚本读不到，被注入脚本也偷不走。
 * SameSite=Lax：别的网站发来的 POST、PUT、DELETE 不带这个 Cookie。
 */
export const cookie = (name, value, maxAge) => `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

export function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === `__Host-${name}`) return v || null;
  }
  return null;
}

const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/** 猜不到的随机串（256 位） */
export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text) => base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
