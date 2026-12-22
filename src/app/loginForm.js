// 登录按钮和邮箱验证码表单。首页「账号」一栏和登录弹窗各放一份。
import { el } from './ui.js';

/** 断网时浏览器给的错误是英文的 TypeError */
export const explain = (err) => (err instanceof TypeError ? '连不上账号服务，请检查网络后再试' : err.message);

/**
 * @param {{account:ReturnType<import('./account.js').createAccount>, onLeave?:()=>void}} opts
 *   onLeave：马上要离开网页去 GitHub，在这之前调用
 */
export function createLoginForm({ account, onLeave }) {
  const element = el('div', { class: 'login-form' });
  /** 填到哪一步：null 选登录方式，'email' 填邮箱，'code' 填验证码 */
  let step = null,
    email = '';
  const button = (label, onclick) => el('button', { type: 'button', class: 'btn', onclick }, label);

  function go(next) {
    step = next;
    render();
    element.querySelector('input')?.focus();
  }

  function choices() {
    return el(
      'div',
      { class: 'login-choices' },
      button('用邮箱登录', () => go('email')),
      button('用 GitHub 登录', () => {
        onLeave?.();
        location.href = account.loginUrl;
      }),
    );
  }

  /** 第一步填邮箱，第二步填邮件里的验证码；回车就能提交 */
  function emailForm(error) {
    const sending = step === 'email';
    const input = sending
      ? el('input', {
          type: 'email',
          required: '',
          autocomplete: 'email',
          placeholder: '你的邮箱',
          'aria-label': '邮箱',
          value: email,
        })
      : el('input', {
          type: 'text',
          required: '',
          inputmode: 'numeric',
          autocomplete: 'one-time-code',
          pattern: '\\s*[0-9]{6}\\s*',
          title: '6 位数字',
          placeholder: '6 位验证码',
          'aria-label': '验证码',
        });
    const submit = el('button', { type: 'submit', class: 'btn primary' }, sending ? '发送验证码' : '登录');
    return el(
      'form',
      {
        class: 'account-form',
        onsubmit: async (e) => {
          e.preventDefault();
          submit.disabled = true;
          error.textContent = '';
          try {
            if (sending) {
              email = input.value.trim();
              await account.sendCode(email);
              go('code');
            } else {
              await account.loginWithCode(email, input.value.trim());
              step = null;
              render();
            }
          } catch (err) {
            console.warn('[账号]', err);
            error.textContent = explain(err);
            submit.disabled = false;
          }
        },
      },
      el(
        'p',
        { class: 'account-note' },
        sending
          ? '会往这个邮箱发一封验证码，第一次登录会自动建好账号。'
          : `验证码已发到 ${email}，10 分钟内有效。没收到的话，看看垃圾邮件。`,
      ),
      input,
      submit,
      button(sending ? '取消' : '换个邮箱', () => go(sending ? null : 'email')),
    );
  }

  function render(message = '') {
    const error = el('p', { class: 'login-error', role: 'alert' }, message);
    element.replaceChildren(step ? emailForm(error) : choices(), error);
  }
  render();

  return {
    element,
    /** 已经开始填邮箱或验证码 */
    get started() {
      return step !== null;
    },
    /** 回到第一步，message 是要提示的错误 */
    reset(message) {
      step = null;
      render(message);
    },
  };
}
