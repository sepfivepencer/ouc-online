// 实验入口：https://gtaschool.tech/?lab=fireworks 是填写页，后面带上 #… 就是一场烟花演出。
// 开场时间、夜空里的字和字幕都写在 # 后面。浏览器不会把这一段发给服务器，代码里也没有，只有拿到链接的人能看到。

const LAB = 'fireworks';

/** 夜空里最多几组字、每组几个字；字幕最多几句、每句几个字 */
export const LIMITS = { sky: 3, skyChars: 6, lines: 30, lineChars: 60 };

/**
 * @typedef {object} Show
 * @property {number|null} at 开场时间（UTC 毫秒）；null 表示点「入场」后马上开始，用来试放
 * @property {string[]} sky 用烟花拼在夜空里的字
 * @property {string[]} lines 字幕，一句一项
 * @property {boolean} song 放不放生日歌的旋律
 */

/** 去掉空行，裁到上限。按字符裁，不会把表情切成两半 */
function clean(list, count, chars) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => typeof s === 'string')
    .map((s) => [...s.trim()].slice(0, chars).join(''))
    .filter(Boolean)
    .slice(0, count);
}

/** 链接可能被改过，填写页也可能填多了：整理成一定能放的样子 @returns {Show} */
export function normalizeShow({ at, sky, lines, song } = {}) {
  return {
    at: Number.isFinite(at) && Math.abs(at) < 8.64e15 ? at : null,
    sky: clean(sky, LIMITS.sky, LIMITS.skyChars),
    lines: clean(lines, LIMITS.lines, LIMITS.lineChars),
    song: song !== false,
  };
}

/** 开场时间只到分钟，所以链接里存分钟数，短一些 */
const MINUTE = 60e3;

/** @param {Show} show @returns {string} 只含字母、数字、- 和 _，聊天软件不会把链接截断 */
export function encodeShow(show) {
  const { at, sky, lines, song } = normalizeShow(show);
  const bytes = new TextEncoder().encode(
    JSON.stringify([at === null ? 0 : Math.round(at / MINUTE), sky, lines, song ? 1 : 0]),
  );
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** @param {string} code @returns {Show|null} 读不出来（链接没复制完整）时返回 null */
export function decodeShow(code) {
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)));
    const [minutes, sky, lines, song] = JSON.parse(text);
    return normalizeShow({ at: minutes ? minutes * MINUTE : null, sky, lines, song: song !== 0 });
  } catch {
    return null;
  }
}

/** @param {Show} show @param {string} [page] 当前网址，只取域名和路径 */
export function buildShowUrl(show, page = location.href) {
  const { origin, pathname } = new URL(page);
  return `${origin}${pathname}?lab=${LAB}#${encodeShow(show)}`;
}

/**
 * 现在的网址是不是实验入口。
 * @returns {{show:Show|null, broken:boolean}|null} show 是 null 就打开填写页；broken：带着内容但读不出来
 */
export function readShowLink({ search, hash } = location) {
  if (new URLSearchParams(search).get('lab') !== LAB) return null;
  const code = hash.slice(1);
  const show = code ? decodeShow(code) : null;
  return { show, broken: Boolean(code) && !show };
}

/** 离开演出回到首页后，把网址恢复成普通首页 */
export function clearShowLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('lab')) return;
  url.searchParams.delete('lab');
  url.hash = '';
  history.replaceState(null, '', url);
}

const KEPT = 'show-link';

/** 要离开网页去 GitHub 登录了：记下这条链接，回来时由 restoreShowLink 接上 */
export function keepShowLink() {
  try {
    sessionStorage.setItem(KEPT, location.hash);
  } catch {
    // 记不下也不要紧，重新打开链接就行
  }
}

/** 登录回来后把网址换回演出链接，只换一次 */
export function restoreShowLink() {
  try {
    const hash = sessionStorage.getItem(KEPT);
    sessionStorage.removeItem(KEPT);
    if (hash) history.replaceState(null, '', `?lab=${LAB}${hash}`);
  } catch {
    // 见上
  }
}
