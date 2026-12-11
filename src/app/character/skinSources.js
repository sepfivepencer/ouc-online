// 在线皮肤来源：按玩家名（或 UUID）获取、按图片链接获取。只返回 PNG Blob，校验和转换交给 readSkinFile。
// 玩家名查询走第三方皮肤镜像（允许网页跨域读取），第一个失败时依次换下一个。

/** 玩家名：3～16 位字母、数字、下划线；也接受 32 位 UUID（可带连字符） */
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

export const PLAYER_SKIN_MIRRORS = [
  { name: 'Crafthead', url: (id) => `https://crafthead.net/skin/${id}` },
  { name: 'mc-heads', url: (id) => `https://mc-heads.net/skin/${id}` }
];

/** @returns {string|null} 规范化后的玩家名 / UUID，不合法时返回 null */
export function normalizePlayerId(input) {
  const s = String(input || '').trim();
  if (NAME_RE.test(s)) return s;
  if (UUID_RE.test(s)) return s.replace(/-/g, '').toLowerCase();
  return null;
}

/** @returns {string[]} 依次尝试的皮肤地址 */
export function playerSkinUrls(input) {
  const id = normalizePlayerId(input);
  if (!id) throw new Error('玩家名只能是 3～16 位字母、数字或下划线（也可以填 UUID）');
  return PLAYER_SKIN_MIRRORS.map((m) => m.url(encodeURIComponent(id)));
}

/** 校验并规范化用户粘贴的图片链接（只允许 http/https） */
export function normalizeImageUrl(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch { throw new Error('请输入完整的图片链接（以 https:// 开头）'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('只支持 http 或 https 链接');
  return u.href;
}

async function fetchPng(url, fetchImpl, signal) {
  let res;
  try {
    res = await fetchImpl(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    // 浏览器里跨域被拒、断网都表现为 TypeError
    throw new Error('无法读取（对方网站不允许跨域读取，或网络不通）');
  }
  if (res.status === 404) throw new Error('找不到（404）');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (type && !type.startsWith('image/')) throw new Error(`返回的不是图片（${type}）`);
  const blob = await res.blob();
  if (blob.size > 1024 * 1024) throw new Error('图片太大，皮肤 PNG 一般只有几 KB');
  // readSkinFile 只认 image/png；有的服务不带类型，这里补上
  return blob.type === 'image/png' ? blob : new Blob([blob], { type: 'image/png' });
}

/**
 * 按玩家名获取皮肤 PNG：依次尝试各个镜像。
 * @returns {Promise<{blob:Blob, source:string, name:string}>}
 */
export async function fetchPlayerSkin(input, { fetchImpl = fetch, signal } = {}) {
  const id = normalizePlayerId(input);
  const urls = playerSkinUrls(input);
  const errors = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      return { blob: await fetchPng(urls[i], fetchImpl, signal), source: PLAYER_SKIN_MIRRORS[i].name, name: id };
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      errors.push(`${PLAYER_SKIN_MIRRORS[i].name}：${err.message}`);
    }
  }
  throw new Error(`没有取到玩家「${id}」的皮肤。${errors.join('；')}`);
}

/**
 * 按图片链接获取皮肤 PNG。
 * @returns {Promise<{blob:Blob, name:string}>}
 */
export async function fetchSkinFromUrl(input, { fetchImpl = fetch, signal } = {}) {
  const url = normalizeImageUrl(input);
  const blob = await fetchPng(url, fetchImpl, signal);
  const file = decodeURIComponent(new URL(url).pathname.split('/').pop() || '').replace(/\.png$/i, '');
  return { blob, name: file.slice(0, 20) || '链接皮肤' };
}
