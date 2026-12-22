// 网站更新检测。每次部署后文件名里的哈希会变，GitHub Pages 会删掉旧文件：
// 更新前就打开着的页面再去下载地标、校园数据等文件会 404。发现页面过期时刷新，并接着打开用户选的学校。

/** 旧版本的页面写、新版本的页面读，所以格式不能改 */
const PENDING_KEY = 'pending-school';
const LOGIN_KEY = 'pending-school-login';

/** 从首页 HTML 里取入口脚本地址（文件名带哈希，可当版本号）；不是构建后的首页时返回 null */
export function entryScript(html) {
  return html.match(/<script\b[^>]*\bsrc="([^"]*\/index-[\w-]+\.js)"/)?.[1] ?? null;
}

const currentEntry = () => entryScript(document.head.innerHTML);

/**
 * 线上是否已经有新版本。查不到（断网、超时、开发模式）一律当作没有，不会抛出。
 * @param {{timeout?:number}} [opts] 毫秒
 * @returns {Promise<boolean>}
 */
export async function isOutdated({ timeout = 4000 } = {}) {
  const mine = currentEntry();
  if (!mine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    // cache: 'reload' 跳过缓存，同时把新首页写进缓存，随后刷新就能拿到新版本
    const res = await fetch(location.pathname, { cache: 'reload', signal: controller.signal });
    if (!res.ok) return false;
    const latest = entryScript(await res.text());
    return latest !== null && latest !== mine;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 要离开网页去 GitHub 登录了，记下这所学校，回来时由 takePendingSchool 接着打开。
 * 记不下（例如禁用了存储）也不要紧，回来时停在首页。
 */
export function rememberSchool(school) {
  try {
    sessionStorage.setItem(LOGIN_KEY, JSON.stringify(school));
  } catch {
    // 见上
  }
}

/**
 * 刷新到新版本，刷新后由 takePendingSchool 接着打开这所学校。
 * @returns {boolean} false 表示记不下要打开的学校（例如禁用了存储），没有刷新
 */
export function reloadInto(school) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(school));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/**
 * 取出离开前要打开的学校，只取一次
 * @returns {{school:object, updated:boolean}|null} updated：是因为网站更新才离开的
 */
export function takePendingSchool() {
  try {
    const updated = sessionStorage.getItem(PENDING_KEY);
    const saved = updated ?? sessionStorage.getItem(LOGIN_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    sessionStorage.removeItem(LOGIN_KEY);
    return saved ? { school: JSON.parse(saved), updated: updated !== null } : null;
  } catch {
    return null;
  }
}
