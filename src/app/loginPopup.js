// 打开首页时主动弹出的登录框，可以叉掉。首页「账号」一栏一直都在，叉掉后还能从那里登录。
import { $, el, toast } from './ui.js';
import { safeStorage } from './account.js';
import { createLoginForm } from './loginForm.js';

/** 上次叉掉的时间（毫秒） */
const CLOSED_AT = 'login-popup-closed-at';
/** 叉掉后这么久不再主动弹出 */
export const QUIET_MS = 7 * 24 * 3600 * 1000;

/** 现在该不该主动弹出。只有确定没登录才弹：正在连接、连不上、没配置接口都不弹 */
export function shouldOffer({ status, closedAt, now = Date.now() }) {
  // 用绝对值：设备时间被往回调过，也不会永远不弹
  return status === 'out' && !(Math.abs(now - closedAt) < QUIET_MS);
}

/** @param {{account:ReturnType<import('./account.js').createAccount>, onLeave?:()=>void}} opts onLeave 见 createLoginForm */
export function setupLoginPopup({ account, onLeave }) {
  const storage = safeStorage();
  /** 弹窗开着时是关闭它的函数 */
  let close = null;

  /** @param {{error?:string, note?:string}} [opts] error：登录失败回来时要显示的话；note：为什么要登录 */
  function open({ error, note = '登录后，换设备也能找回你的角色和去过的学校。' } = {}) {
    if (close) return;
    const form = createLoginForm({ account, onLeave });
    if (error) form.reset(error);
    const dismiss = () => {
      storage.setItem(CLOSED_AT, String(Date.now()));
      close();
    };
    const onEsc = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      dismiss();
    };
    const box = el(
      'div',
      { class: 'modal login-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '登录', tabindex: '-1' },
      el(
        'header',
        { class: 'modal-head' },
        el('h2', {}, '登录'),
        el(
          'button',
          { type: 'button', class: 'modal-close', title: '关闭（Esc）', 'aria-label': '关闭', onclick: dismiss },
          '×',
        ),
      ),
      el(
        'div',
        { class: 'modal-body' },
        el('p', { class: 'account-note' }, note),
        form.element,
        el(
          'p',
          { class: 'login-skip' },
          '不登录也能玩，关掉这个窗口就行。',
          el('a', { href: 'privacy.html', target: '_blank' }, '存了哪些数据'),
        ),
      ),
    );
    const backdrop = el(
      'div',
      {
        class: 'modal-backdrop',
        // 填到一半时点到旁边不关：去邮箱看完验证码，点回网页很容易点到这里
        onclick: (e) => {
          if (e.target === backdrop && !form.started) dismiss();
        },
      },
      box,
    );
    const unwatch = account.onChange(({ status, name }) => {
      if (status !== 'in' && status !== 'offline') return;
      close();
      if (status === 'in') toast(`已登录：${name}`);
    });
    close = () => {
      close = null;
      unwatch();
      window.removeEventListener('keydown', onEsc, true);
      backdrop.remove();
      $('home').inert = false;
    };
    window.addEventListener('keydown', onEsc, true);
    document.body.append(backdrop);
    $('home').inert = true; // 弹窗开着时，Tab 键不会跑到后面的首页上
    box.focus();
  }

  return {
    /** 回到首页时调用：没登录，最近也没叉掉过，就弹出来 */
    offer() {
      if (shouldOffer({ status: account.state.status, closedAt: Number(storage.getItem(CLOSED_AT) ?? NaN) })) open();
    },
    /** 用户想做一件要登录的事 @param {string} note 登录后能做什么 */
    ask(note) {
      if (account.state.status === 'out') open({ note });
      else if (account.state.status !== 'in') toast('暂时连不上账号服务，请稍后再试');
    },
    /** 从 GitHub 回来但没登录成功：不管最近有没有叉掉过，都弹出来让人重试 */
    retry(message) {
      if (account.state.status === 'out') open({ error: message });
      else toast(message, 6000);
    },
  };
}
