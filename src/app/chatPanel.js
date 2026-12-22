// 校园里的聊天面板：左边一个「💬 聊天」按钮，点开是这所学校的聊天室；登录并起了昵称的人还有「好友」一栏。
// 房间的连接在 chatRoom.js，好友和私聊窗口在 friendsPanel.js。
import { el, toast } from './ui.js';
import { confirmButton, createMessageList, createSayForm, when } from './chatParts.js';
import { createFriendsPanel } from './friendsPanel.js';
import { explain } from './loginForm.js';

/**
 * @param {HTMLElement} host
 * @param {{account:ReturnType<import('./account.js').createAccount>, room:ReturnType<import('./chatRoom.js').createChatRoom>, onLogin:()=>void, onOpen?:()=>void}} opts
 *   onLogin：没登录的人想发言；onOpen：面板或私聊窗口打开了，手机上要收起别的面板
 */
export function createChatPanel(host, { account, room, onLogin, onOpen }) {
  let opened = false,
    /** 连上过一次才显示按钮：聊天室还没部署或连不上时，不放一个点了没用的按钮 */
    ready = false,
    /** 现在看的是「好友」一栏 */
    onFriends = false,
    renaming = false,
    /** 看过的最后一条；null 表示刚进来，之前的消息都不算未读 */
    seen = null,
    /** 正在发的话。被拒绝时放回输入框，不用重打 */
    sending = '';

  const badge = el('span', { class: 'chat-badge hidden' });
  const button = el(
    'button',
    {
      type: 'button',
      class: 'btn chat-btn hidden',
      title: '聊天（回车）',
      'aria-expanded': 'false',
      onclick: () => open(),
    },
    '💬',
    el('span', { class: 'btn-text' }, ' 聊天'),
    badge,
  );
  const tab = (label, friends, ...more) =>
    el('button', { type: 'button', class: 'chat-tab', onclick: () => show(friends) }, label, ...more);
  const friendsBadge = el('span', { class: 'chat-badge hidden' });
  const roomTab = tab('聊天室', false),
    friendsTab = tab('好友', true, friendsBadge);

  const people = el('summary', {});
  const names = el('ul', {});
  const messages = createMessageList({
    keyOf: (m) => [m, room.state.me, friends.relation(m.user)],
    isMine: (m) => m.user === room.state.me?.id,
    row,
  });
  const foot = el('div', { class: 'chat-foot' });
  const roomView = el(
    'div',
    { class: 'chat-view' },
    el('details', { class: 'chat-people' }, people, names),
    messages.node,
    foot,
  );
  const friends = createFriendsPanel({ account, onChange: () => render() });
  const panel = el(
    'section',
    { class: 'chat-panel hidden', 'aria-label': '聊天' },
    el(
      'header',
      { class: 'chat-head' },
      roomTab,
      friendsTab,
      el(
        'button',
        { type: 'button', class: 'modal-close', title: '收起（Esc）', 'aria-label': '收起', onclick: () => close() },
        '×',
      ),
    ),
    roomView,
    friends.list,
  );
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.stopPropagation();
    close();
  });
  host.append(button, panel, friends.box); // 窄屏上私聊窗口盖在面板上，所以放在后面

  const say = createSayForm({
    label: '说点什么',
    placeholder: '说点什么，所有人都能看到',
    onSay(text) {
      if (!room.say(text)) throw new Error('聊天室断开了，正在重新连接');
      sending = text;
    },
  });
  const loginButton = el('button', { type: 'button', class: 'btn primary', onclick: onLogin }, '登录后发言');

  function nicknameForm() {
    const old = account.state.nickname;
    const error = el('p', { class: 'login-error', role: 'alert' });
    const field = el('input', {
      type: 'text',
      required: '',
      maxlength: '16',
      autocomplete: 'nickname',
      placeholder: '你的昵称',
      'aria-label': '昵称',
      value: old ?? '',
    });
    const submit = el('button', { type: 'submit', class: 'btn primary' }, '确定');
    return el(
      'form',
      {
        class: 'chat-form',
        onsubmit: async (e) => {
          e.preventDefault();
          submit.disabled = true;
          error.textContent = '';
          try {
            renaming = false; // 改成功后账号状态会变，跟着重画
            await account.setNickname(field.value);
            say.input.focus();
          } catch (err) {
            console.warn('[聊天]', err);
            renaming = Boolean(old);
            error.textContent = explain(err);
            submit.disabled = false;
          }
        },
      },
      el('p', { class: 'account-note' }, old ? '改昵称，说过的话也会跟着变' : '起个昵称就能发言，别人看到的是它'),
      field,
      submit,
      old ? el('button', { type: 'button', class: 'btn', onclick: () => rename(false) }, '取消') : null,
      error,
    );
  }
  function rename(on) {
    renaming = on;
    footKind = '';
    renderFoot();
    foot.querySelector('input')?.focus();
  }

  /** 底部现在是哪一种。没变就不重画，免得打到一半的字没了 */
  let footKind = '';
  function renderFoot() {
    const { status, nickname } = account.state;
    const kind = status !== 'in' ? 'login' : renaming || !nickname ? 'name' : `say ${nickname}`;
    if (kind === footKind) return;
    footKind = kind;
    if (kind === 'login') foot.replaceChildren(loginButton);
    else if (kind === 'name') foot.replaceChildren(nicknameForm());
    else
      foot.replaceChildren(
        say.form,
        el(
          'p',
          { class: 'chat-me' },
          `你是 ${nickname}`,
          el('button', { type: 'button', onclick: () => rename(true) }, '改昵称'),
        ),
      );
  }

  /** 一条消息能做什么 */
  function actions(m, me) {
    if (!me) return [];
    if (m.user === me.id) return [confirmButton('撤回', '确定撤回？', () => room.remove(m.id))];
    const friend = friends.action({ id: m.user });
    if (me.admin)
      return [
        friend,
        confirmButton('删除', '确定删除？', () => room.remove(m.id)),
        confirmButton('禁言', '禁言 7 天并删掉 TA 的全部消息？', () => room.mute(m.id)),
      ];
    return [
      friend,
      confirmButton('举报', '确定举报？', () => {
        if (room.report(m.id)) toast('已举报。几个人举报后，这条消息会自动删除');
      }),
    ];
  }
  function row(m) {
    const { me } = room.state;
    const tools = el('span', { class: 'chat-tools' }, actions(m, me));
    return el(
      'li',
      {
        class: m.user === me?.id ? 'mine' : '',
        // 手机上没有鼠标悬停，点一下消息才显示操作
        onclick: (e) => {
          if (e.target.closest('button')) return;
          const on = tools.classList.contains('on');
          messages.node.querySelector('.chat-tools.on')?.classList.remove('on');
          tools.classList.toggle('on', !on);
        },
      },
      el(
        'p',
        { class: 'chat-meta' },
        el('strong', {}, m.name ?? ''),
        ` ${when(m.at)} `,
        m.reports ? el('em', {}, `被举报 ${m.reports} 次 `) : null,
        tools,
      ),
      el('p', { class: 'chat-text' }, m.text),
    );
  }

  function renderPeople({ status, online, guests, me }) {
    people.textContent = status === 'open' ? `在线 ${online.length + guests} 人` : '正在连接…';
    names.replaceChildren(
      ...online.map((p) => el('li', {}, p.name, p.id === me?.id ? '（我）' : friends.action(p))),
      ...(guests ? [el('li', {}, `${guests} 位没登录或没起昵称的同学`)] : []),
    );
  }
  function renderBadge(node, n) {
    node.textContent = n > 99 ? '99+' : n;
    node.classList.toggle('hidden', !n);
  }

  function render() {
    const { state } = room;
    if (state.status === 'open' && !ready) {
      ready = true;
      button.classList.remove('hidden');
    }
    if (!friends.ready) onFriends = false;
    const last = state.messages.at(-1)?.id ?? 0;
    if (state.status === 'open' && (seen === null || (opened && !onFriends))) seen = last;
    const inRoom = seen === null ? 0 : state.messages.filter((m) => m.id > seen && m.user !== state.me?.id).length;
    const unread = inRoom + friends.waiting;
    renderBadge(badge, unread);
    renderBadge(friendsBadge, friends.waiting);
    button.setAttribute('aria-label', unread ? `聊天，${unread} 条未读` : '聊天');
    friendsTab.classList.toggle('hidden', !friends.ready);
    roomTab.setAttribute('aria-pressed', String(!onFriends));
    friendsTab.setAttribute('aria-pressed', String(onFriends));
    roomView.classList.toggle('hidden', onFriends);
    friends.list.classList.toggle('hidden', !onFriends);
    if (!opened) return;
    renderPeople(state);
    const empty = { connecting: '正在连接…', lost: '连不上聊天室，正在重试…', open: '还没有人说话，来说第一句吧' };
    messages.render(state.messages, empty[state.status]);
    renderFoot();
  }
  /** 换到「好友」或「聊天室」 */
  function show(friendsOne) {
    onFriends = friendsOne;
    render();
    if (!onFriends) messages.toBottom();
  }

  const stopListening = room.listen({
    change: () => render(),
    error(text, of) {
      toast(text);
      if (of === 'say') say.putBack(sending);
    },
  });
  // 登录、退出、改昵称后重新连接，房间才知道你现在是谁
  const identity = ({ status, nickname }) => `${status === 'in'} ${nickname}`;
  let was = identity(account.state);
  const unwatch = account.onChange((s) => {
    if (identity(s) !== was) {
      was = identity(s);
      room.reconnect();
    }
    if (opened) renderFoot();
  });

  function open() {
    if (!ready) return;
    if (!opened) {
      opened = true;
      onOpen?.();
      panel.classList.remove('hidden');
      button.classList.add('hidden');
      button.setAttribute('aria-expanded', 'true');
      show(friends.waiting > 0);
    }
    (onFriends ? friendsTab : foot.querySelector('input, button')).focus();
  }
  /** 收起面板，私聊窗口也一起关 */
  function close() {
    friends.close();
    if (!opened) return;
    opened = false;
    panel.classList.add('hidden');
    button.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'false');
    document.activeElement?.blur(); // 焦点还在输入框里的话，走路的按键会没反应
  }

  return {
    open,
    close,
    isFriend: (id) => friends.relation(id) === 'friend',
    /**
     * 在校园里点了一个人：是好友就打开私聊
     * @returns {HTMLElement|null} 不是好友时，返回「加好友」之类的按钮
     */
    meet(person) {
      if (person.id && friends.relation(person.id) === 'friend') {
        onOpen?.();
        friends.open(person.id);
        return null;
      }
      const action = person.id ? friends.action(person) : null;
      if (!person.id) toast('这位同学没有登录或没起昵称，加不了好友');
      else if (!action) toast('登录并起个昵称后，可以加 TA 为好友');
      return action;
    },
    dispose() {
      unwatch();
      stopListening();
      friends.dispose();
      button.remove();
      panel.remove();
    },
  };
}
