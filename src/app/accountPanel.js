// 首页的「账号」一栏：登录、退出、删除账号。
import { $, el, toast } from './ui.js';

/** @param {{account:ReturnType<import('./account.js').createAccount>, onSynced:()=>void}} opts onSynced：最近访问可能变了 */
export function setupAccountPanel({ account, onSynced }) {
  const body = $('account-body');
  let confirming = false;
  /** 邮箱登录填到哪一步：null 没打开，'email' 填邮箱，'code' 填验证码 */
  let step = null,
    email = '';
  const button = (label, onclick, props) => el('button', { type: 'button', class: 'btn', onclick, ...props }, label);
  /** 断网时浏览器给的错误是英文的 TypeError */
  const explain = (err) => (err instanceof TypeError ? '连不上账号服务，请检查网络后再试' : err.message);
  const hint = (text) => el('small', { class: 'hint-inline' }, text);
  /** 按下后先禁用，做完由状态变化重画；失败就提示并恢复 */
  const action =
    (run, done) =>
    async ({ currentTarget: b }) => {
      b.disabled = true;
      try {
        await run();
        toast(done);
      } catch (err) {
        console.warn('[账号]', err);
        toast(explain(err), 6000);
      }
      confirming = false;
      render();
      onSynced();
    };

  function content({ status, name, replaced }) {
    if (status === 'loading') return [hint('正在读取云端的角色…')];
    if (status === 'offline') return [hint('暂时连不上账号服务。角色先存在这台设备上，连上后会自动同步。')];
    if (status === 'out') {
      if (step) return [emailForm()];
      return [
        button('用邮箱登录', () => {
          step = 'email';
          render();
          body.querySelector('input').focus();
        }),
        button('用 GitHub 登录', () => {
          location.href = account.loginUrl;
        }),
        el('p', { class: 'account-note after' }, '登录后，换设备也能找回角色和去过的学校'),
      ];
    }
    if (confirming) {
      return [
        el(
          'p',
          { class: 'account-note' },
          '云端的角色、去过的学校和登录信息会全部删除，不能恢复。这台设备上的会留着。',
        ),
        button('确定删除', action(account.remove, '账号已删除')),
        button('不删了', () => {
          confirming = false;
          render();
        }),
      ];
    }
    return [
      el('p', { class: 'account-note' }, `已登录：${name}。角色和去过的学校会自动存到云端。`),
      ...(replaced
        ? [
            el(
              'p',
              { class: 'account-note' },
              '已换成你云端的角色。 ',
              button('换回这台设备上的', action(account.restoreReplaced, '已换回')),
            ),
          ]
        : []),
      button('退出登录', action(account.logout, '已退出。这台设备上的角色和记录已清掉，云端的还在')),
      button('删除账号', () => {
        confirming = true;
        render();
      }),
    ];
  }
  /** 第一步填邮箱，第二步填邮件里的验证码；回车就能提交 */
  function emailForm() {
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
    const back = button(sending ? '取消' : '换个邮箱', () => {
      step = sending ? null : 'email';
      render();
    });
    return el(
      'form',
      {
        class: 'account-form',
        onsubmit: async (e) => {
          e.preventDefault();
          submit.disabled = true;
          try {
            if (sending) {
              email = input.value.trim();
              await account.sendCode(email);
              step = 'code';
              render();
              body.querySelector('input').focus();
            } else {
              await account.loginWithCode(email, input.value.trim());
              step = null;
            }
          } catch (err) {
            console.warn('[账号]', err);
            toast(explain(err), 6000);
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
      back,
    );
  }
  function render() {
    $('account-section').classList.toggle('hidden', account.state.status === 'off');
    body.replaceChildren(...content(account.state));
  }

  account.onChange(({ status }) => {
    render();
    if (status === 'in') onSynced();
  });
  render();
}
