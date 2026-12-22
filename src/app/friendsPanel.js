// 好友列表和私聊小窗口。列表放在聊天面板的「好友」一栏里（chatPanel.js），数据在 friends.js。
import { el, hideToast, toast } from './ui.js';
import { actionButton, confirmButton, createMessageList, createSayForm, when } from './chatParts.js';
import { createFriends } from './friends.js';
import { explain } from './loginForm.js';

/** 提示里的私聊最多显示这么多个字 */
const NEWS_LENGTH = 40;

/**
 * @param {{account:ReturnType<import('./account.js').createAccount>, onChange:()=>void}} opts onChange：好友、申请或未读数变了
 */
export function createFriendsPanel({ account, onChange }) {
  const list = el('div', { class: 'friend-list' });

  const title = el('strong', {});
  const messages = createMessageList({
    keyOf: (m) => [m.id, friends.state.open.name],
    isMine: (m) => m.user !== friends.state.open.id,
    row: (m) => {
      const { id, name } = friends.state.open;
      const mine = m.user !== id;
      return el(
        'li',
        { class: mine ? 'mine' : '' },
        el('p', { class: 'chat-meta' }, el('strong', {}, mine ? '我' : name), ` ${when(m.at)}`),
        el('p', { class: 'chat-text' }, m.text),
      );
    },
  });
  const say = createSayForm({ label: '私聊', placeholder: '', onSay: (text) => friends.say(text) });
  const box = el(
    'section',
    { class: 'chat-panel direct hidden', 'aria-label': '私聊' },
    el(
      'header',
      { class: 'chat-head' },
      title,
      el(
        'button',
        { type: 'button', class: 'modal-close', title: '关闭（Esc）', 'aria-label': '关闭', onclick: () => close() },
        '×',
      ),
    ),
    messages.node,
    el('div', { class: 'chat-foot' }, say.form),
  );
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.stopPropagation();
    close();
  });

  const friends = createFriends({
    account,
    onChange: render,
    onNews: (text) => {
      const chars = [...text]; // 按字分，不会把一个表情切成两半
      toast(chars.length > NEWS_LENGTH ? `${chars.slice(0, NEWS_LENGTH).join('')}…` : text);
    },
  });

  function group(heading, people, tools) {
    if (!people.length) return [];
    return [
      heading && el('h3', {}, heading),
      el('ul', {}, ...people.map((p) => el('li', {}, ...tools(p).filter(Boolean)))),
    ].filter(Boolean);
  }
  function renderList({ friends: mine, asks, asked }) {
    const name = (p) => el('span', { class: 'friend-name' }, p.name);
    const nodes = [
      ...group('想加你为好友', asks, (p) => [
        name(p),
        actionButton('答应', () => friends.add(p.id)),
        confirmButton('拒绝', '拒绝，TA 不能再加你', () => friends.drop(p.id)),
      ]),
      ...group(asks.length || asked.length ? '好友' : '', mine, (p) => [
        el(
          'button',
          { type: 'button', class: 'friend-name', title: `和 ${p.name} 私聊`, onclick: () => open(p.id) },
          p.name,
          p.unread ? el('span', { class: 'chat-badge' }, p.unread) : null,
        ),
        confirmButton('删除', '删除好友和聊天记录？', () => friends.drop(p.id)),
      ]),
      ...group('等对方答应', asked, (p) => [name(p), actionButton('取消', () => friends.drop(p.id))]),
    ];
    if (!mine.length)
      nodes.push(el('p', { class: 'chat-empty' }, '在聊天室里点「加好友」，对方答应后就能私聊，不在同一所学校也行。'));
    list.replaceChildren(...nodes);
  }

  /** 窗口现在开着和谁的对话 */
  let shown = null;
  function render() {
    const { state } = friends;
    renderList(state);
    const { open: talk } = state;
    box.classList.toggle('hidden', !talk);
    if (talk) {
      title.textContent = talk.name;
      say.input.placeholder = `发给 ${talk.name}`;
      const fresh = shown !== talk.id;
      messages.render(talk.messages ?? [], talk.messages ? '还没有聊过，打个招呼吧' : '正在读取…');
      if (fresh) {
        say.input.value = '';
        messages.toBottom();
      }
    }
    shown = talk?.id ?? null;
    onChange();
  }

  async function open(id) {
    hideToast(); // 多半就是「TA 发来一条」的提示，手机上会挡住对话
    const reading = friends.open(id);
    say.input.focus();
    try {
      await reading;
    } catch (err) {
      console.warn('[私聊]', err);
      toast(explain(err));
      friends.close();
    }
  }
  function close() {
    if (!friends.state.open) return;
    if (box.contains(document.activeElement)) document.activeElement.blur(); // 不然走路的按键会没反应
    friends.close();
  }

  return {
    list,
    /** 打开和一个好友的私聊窗口 */
    open,
    /** 私聊窗口 */
    box,
    close,
    relation: friends.relation,
    get ready() {
      return friends.state.ready;
    },
    get waiting() {
      return friends.waiting;
    },
    /** 对这个人能做什么：加好友、答应、私聊。好友功能用不了时是 null */
    action({ id }) {
      switch (friends.relation(id)) {
        case 'friend':
          return el('button', { type: 'button', onclick: () => open(id) }, '私聊');
        case 'asks':
          return actionButton('答应加好友', () => friends.add(id));
        case 'asked':
          return el('span', {}, '已申请好友');
        case 'none':
          return actionButton('加好友', async () => {
            await friends.add(id);
            toast('已申请，对方答应后就能私聊');
          });
        default:
          return null;
      }
    },
    dispose() {
      friends.dispose();
      box.remove();
    },
  };
}
