// 校园里的聊天室面板：左边一个「💬 聊天」按钮，点开看消息、发言。连接在 chatRoom.js。
import { el, toast } from './ui.js';
import { createChatRoom, roomIdOf } from './chatRoom.js';
import { explain } from './loginForm.js';

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
/** 今天的只写时间，更早的加上日期 */
export function when(at, now = Date.now()) {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  return sameDay ? clock.format(at) : `${date.format(at)} ${clock.format(at)}`;
}

/**
 * @param {HTMLElement} host
 * @param {{account:ReturnType<import('./account.js').createAccount>, campus:object, onLogin:()=>void, onOpen?:()=>void}} opts
 *   onLogin：没登录的人想发言；onOpen：面板打开了，手机上要收起别的面板
 * @returns {{open:()=>void, close:()=>void, dispose:()=>void}|null} 没配置账号接口时没有聊天室
 */
export function createChatPanel(host, { account, campus, onLogin, onOpen }) {
  const url = account.roomUrl(roomIdOf(campus));
  if (!url) return null;
  let opened = false,
    /** 连上过一次才显示按钮：聊天室还没部署或连不上时，不放一个点了没用的按钮 */
    ready = false,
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
      title: '聊天室（回车）',
      'aria-expanded': 'false',
      onclick: () => open(),
    },
    '💬',
    el('span', { class: 'btn-text' }, ' 聊天'),
    badge,
  );
  const people = el('summary', {});
  const names = el('p', {});
  const list = el('ol', { class: 'chat-list', role: 'log', 'aria-label': '消息' });
  const foot = el('div', { class: 'chat-foot' });
  const panel = el(
    'section',
    { class: 'chat-panel hidden', 'aria-label': '聊天室' },
    el(
      'header',
      { class: 'chat-head' },
      el('details', { class: 'chat-people' }, people, names),
      el(
        'button',
        { type: 'button', class: 'modal-close', title: '收起（Esc）', 'aria-label': '收起', onclick: () => close() },
        '×',
      ),
    ),
    list,
    foot,
  );
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.stopPropagation();
    close();
  });
  host.append(button, panel);

  const input = el('input', {
    type: 'text',
    maxlength: '200',
    autocomplete: 'off',
    enterkeyhint: 'send',
    placeholder: '说点什么，所有人都能看到',
    'aria-label': '说点什么',
  });
  const sayForm = el(
    'form',
    {
      class: 'chat-form',
      onsubmit: (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        if (!room.say(text)) return toast('聊天室断开了，正在重新连接');
        sending = text;
        input.value = '';
      },
    },
    input,
    el('button', { type: 'submit', class: 'btn primary' }, '发送'),
  );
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
            input.focus();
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
        sayForm,
        el(
          'p',
          { class: 'chat-me' },
          `你是 ${nickname}`,
          el('button', { type: 'button', onclick: () => rename(true) }, '改昵称'),
        ),
      );
  }

  /** 一条消息能做什么。危险的操作要再点一次确认 */
  function actions(m, me) {
    if (!me) return [];
    const ask = (label, sure, run) => {
      const b = el('button', { type: 'button' }, label);
      b.addEventListener('click', () => {
        if (b.textContent !== sure) {
          b.textContent = sure;
          return;
        }
        b.disabled = true;
        run();
      });
      return b;
    };
    if (m.user === me.id) return [ask('撤回', '确定撤回？', () => room.remove(m.id))];
    if (me.admin)
      return [
        ask('删除', '确定删除？', () => room.remove(m.id)),
        ask('禁言', '禁言 7 天并删掉 TA 的全部消息？', () => room.mute(m.id)),
      ];
    return [
      ask('举报', '确定举报？', () => {
        if (room.report(m.id)) toast('已举报。几个人举报后，这条消息会自动删除');
      }),
    ];
  }
  function row(m, me) {
    const tools = el('span', { class: 'chat-tools' }, actions(m, me));
    return el(
      'li',
      {
        class: m.user === me?.id ? 'mine' : '',
        // 手机上没有鼠标悬停，点一下消息才显示操作
        onclick: (e) => {
          if (e.target.closest('button')) return;
          const on = tools.classList.contains('on');
          list.querySelector('.chat-tools.on')?.classList.remove('on');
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

  /** 编号 -> {元素, 画的是什么}，只重画变了的，正在确认的按钮不会被别人的新消息打断 */
  let rows = new Map();
  function renderList({ messages, me, status }) {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const last = messages.at(-1);
    const justSaid = last && last.user === me?.id && !rows.has(last.id);
    const next = new Map();
    for (const m of messages) {
      const key = JSON.stringify([m, me]);
      const old = rows.get(m.id);
      next.set(m.id, old?.key === key ? old : { key, node: row(m, me) });
    }
    rows = next;
    const nodes = [...rows.values()].map((r) => r.node);
    const empty = { connecting: '正在连接…', lost: '连不上聊天室，正在重试…', open: '还没有人说话，来说第一句吧' };
    if (!nodes.length) nodes.push(el('li', { class: 'chat-empty' }, empty[status]));
    if (nodes.length !== list.children.length || nodes.some((n, i) => n !== list.children[i]))
      list.replaceChildren(...nodes);
    // 往上翻看旧消息时，来了新消息也不跳走；自己刚说的一定要看得到
    if (atBottom || justSaid) list.scrollTop = list.scrollHeight;
  }

  function render(state) {
    const { status, online, guests, messages, me } = state;
    if (status === 'open' && !ready) {
      ready = true;
      button.classList.remove('hidden');
    }
    const last = messages.at(-1)?.id ?? 0;
    if (status === 'open' && (seen === null || opened)) seen = last;
    const unread = seen === null ? 0 : messages.filter((m) => m.id > seen && m.user !== me?.id).length;
    badge.textContent = unread > 99 ? '99+' : unread;
    badge.classList.toggle('hidden', !unread);
    button.setAttribute('aria-label', unread ? `聊天，${unread} 条未读` : '聊天');
    people.textContent = status === 'open' ? `在线 ${online.length + guests} 人` : '正在连接…';
    names.textContent = [...online.map((p) => p.name), guests ? `${guests} 位没登录或没起昵称的同学` : '']
      .filter(Boolean)
      .join('、');
    if (!opened) return;
    renderList(state);
    renderFoot();
  }

  const room = createChatRoom({
    url,
    onChange: render,
    onError(text, of) {
      toast(text);
      if (of === 'say' && !input.value) input.value = sending;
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
      render(room.state);
      list.scrollTop = list.scrollHeight;
    }
    foot.querySelector('input, button').focus();
  }
  function close() {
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
    dispose() {
      unwatch();
      room.dispose();
      button.remove();
      panel.remove();
    },
  };
}
