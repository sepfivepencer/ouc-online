// 聊天室（chatPanel.js）和私聊窗口（friendsPanel.js）共用的零件：消息列表、输入框、要再点一次确认的按钮。
import { el, toast } from './ui.js';
import { explain } from './loginForm.js';

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
/** 今天的只写时间，更早的加上日期 */
export function when(at, now = Date.now()) {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  return sameDay ? clock.format(at) : `${date.format(at)} ${clock.format(at)}`;
}

/** 点一下就去做的按钮，只能点一次；失败了说明原因，可以再点 */
export function actionButton(label, run) {
  const b = el('button', { type: 'button' }, label);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await run();
    } catch (err) {
      console.warn(`[${label}]`, err);
      toast(explain(err));
      b.disabled = false;
    }
  });
  return b;
}

/** 危险的操作：第一次点只是把字换成 sure，再点一次才做 */
export function confirmButton(label, sure, run) {
  const b = actionButton(sure, run);
  const ask = () => {
    first.replaceWith(b);
    b.focus();
  };
  const first = el('button', { type: 'button', onclick: ask }, label);
  return first;
}

/**
 * 消息列表。
 * @param {{row:(m:object)=>HTMLElement, keyOf:(m:object)=>unknown, isMine:(m:object)=>boolean}} opts
 *   keyOf：这一行画的内容由什么决定，变了才重画，正在确认的按钮不会被别人的新消息打断
 */
export function createMessageList({ row, keyOf, isMine }) {
  const node = el('ol', { class: 'chat-list', role: 'log', 'aria-label': '消息' });
  /** 编号 -> {元素, 画的是什么} */
  let rows = new Map();
  const toBottom = () => {
    node.scrollTop = node.scrollHeight;
  };
  return {
    node,
    toBottom,
    /** @param {string} empty 一条消息也没有时写什么 */
    render(messages, empty) {
      const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
      const last = messages.at(-1);
      const justSaid = last && isMine(last) && !rows.has(last.id);
      const next = new Map();
      for (const m of messages) {
        const key = JSON.stringify(keyOf(m));
        const old = rows.get(m.id);
        next.set(m.id, old?.key === key ? old : { key, node: row(m) });
      }
      rows = next;
      const nodes = [...rows.values()].map((r) => r.node);
      if (!nodes.length) nodes.push(el('li', { class: 'chat-empty' }, empty));
      if (nodes.length !== node.children.length || nodes.some((n, i) => n !== node.children[i]))
        node.replaceChildren(...nodes);
      // 往上翻看旧消息时，来了新消息也不跳走；自己刚说的一定要看得到
      if (atBottom || justSaid) toBottom();
    },
  };
}

/**
 * 输入框和「发送」。
 * @param {{label:string, placeholder:string, onSay:(text:string)=>void|Promise<void>}} opts onSay 抛出错误就是没发出去
 */
export function createSayForm({ label, placeholder, onSay }) {
  const input = el('input', {
    type: 'text',
    maxlength: '200',
    autocomplete: 'off',
    enterkeyhint: 'send',
    placeholder,
    'aria-label': label,
  });
  /** 没发出去的话放回输入框，不用重打；已经在打下一句就算了 */
  const putBack = (text) => {
    if (!input.value) input.value = text;
  };
  const form = el(
    'form',
    {
      class: 'chat-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        try {
          await onSay(text);
        } catch (err) {
          console.warn('[聊天]', err);
          toast(explain(err));
          putBack(text);
        }
      },
    },
    input,
    el('button', { type: 'submit', class: 'btn primary' }, '发送'),
  );
  return { form, input, putBack };
}
