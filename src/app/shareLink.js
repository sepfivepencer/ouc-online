// 分享链接：学校、角色和站的位置都写在网址里，不需要服务器。朋友打开就能看到你的角色站在那里（见 guest.js）。
// 例：https://gtaschool.tech/?s=ouc-west&a=AAAAAAAAAA&p=35.86123_120.04567_270
//   s 学校编号，a 角色（encodeAvatar 的 10 个字符），p 纬度_经度_朝向（度）
import { decodeAvatar, encodeAvatar } from './character/avatar.js';
import { isTouch } from './device.js';
import { el, toast } from './ui.js';

/**
 * @typedef {{lat:number, lon:number, facing:number}} Place
 * @param {{schoolId:string, avatar:object, place:Place}} what
 * @param {string} [page] 当前网址，只取域名和路径
 */
export function buildShareUrl({ schoolId, avatar, place }, page = location.href) {
  const { origin, pathname } = new URL(page);
  const p = [place.lat.toFixed(5), place.lon.toFixed(5), Math.round(place.facing) % 360].join('_');
  return `${origin}${pathname}?${new URLSearchParams({ s: schoolId, a: encodeAvatar(avatar), p })}`;
}

/**
 * 链接可能被改过或截断：学校编号不对就当普通网址打开，角色或位置不对只忽略那一项。
 * @param {string} [search] 网址的查询部分
 * @returns {{schoolId:string, avatar:object|null, place:Place|null}|null}
 */
export function readShareLink(search = location.search) {
  const q = new URLSearchParams(search);
  const schoolId = q.get('s') ?? '';
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(schoolId)) return null;
  return { schoolId, avatar: decodeAvatar(q.get('a')), place: readPlace(q.get('p')) };
}

function readPlace(text) {
  const m = /^(-?\d{1,2}\.\d+)_(-?\d{1,3}\.\d+)_(\d{1,3})$/.exec(text ?? '');
  return m && { lat: Number(m[1]), lon: Number(m[2]), facing: Number(m[3]) };
}

/** 离开分享的学校后，把网址恢复成普通首页，刷新时不会又打开它 */
export function clearShareLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('s')) return;
  for (const k of ['s', 'a', 'p']) url.searchParams.delete(k);
  history.replaceState(null, '', url);
}

/** 手机上打开系统的分享菜单，电脑上复制链接；两样都不行（例如微信里）就显示出来让人自己复制 */
export async function sendLink(url, title) {
  if (isTouch() && navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // 用户自己关掉了菜单
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('链接已复制。朋友打开就能看到你的角色站在这里', 5000);
  } catch {
    showLink(url);
  }
}

function showLink(url) {
  const input = el('input', { class: 'share-url', type: 'text', readonly: '', value: url, 'aria-label': '分享链接' });
  const close = () => {
    backdrop.remove();
    window.removeEventListener('keydown', onEsc, true);
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  const backdrop = el(
    'div',
    {
      class: 'modal-backdrop',
      onclick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    el(
      'div',
      { class: 'modal', role: 'dialog', 'aria-label': '分享链接' },
      el(
        'header',
        { class: 'modal-head' },
        el('h2', {}, '复制这个链接发给朋友'),
        el('button', { class: 'btn', type: 'button', onclick: close }, '关闭'),
      ),
      el('div', { class: 'modal-body' }, input),
    ),
  );
  window.addEventListener('keydown', onEsc, true);
  document.body.append(backdrop);
  input.focus();
  input.select();
}
