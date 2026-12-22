// 首页的「账号」一栏：登录、退出、删除账号。
import { $, el, toast } from './ui.js';
import { createLoginForm, explain } from './loginForm.js';

/** @param {{account:ReturnType<import('./account.js').createAccount>, onSynced:()=>void}} opts onSynced：最近访问可能变了 */
export function setupAccountPanel({ account, onSynced }) {
  const body = $('account-body');
  let confirming = false;
  const form = createLoginForm({ account });
  const button = (label, onclick, props) => el('button', { type: 'button', class: 'btn', onclick, ...props }, label);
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
      return [
        form.element,
        el(
          'p',
          { class: 'account-note after' },
          '登录后，换设备也能找回角色和去过的学校，还能在聊天室发言。',
          el('a', { href: 'privacy.html', target: '_blank' }, '存了哪些数据'),
        ),
      ];
    }
    if (confirming) {
      return [
        el(
          'p',
          { class: 'account-note' },
          '云端的角色、去过的学校、聊天室里说过的话和登录信息会全部删除，不能恢复。这台设备上的会留着。',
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
