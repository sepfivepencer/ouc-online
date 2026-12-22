// 校内搜索：按建筑名搜索，选中后角色（或鸟瞰镜头）移动过去。
import { el } from './ui.js';

export function createCampusSearch(parent, { onPick }) {
  const input = el('input', {
    type: 'search',
    class: 'campus-search',
    placeholder: '搜索楼名…',
    'aria-label': '搜索校内建筑',
  });
  const list = el('ul', { class: 'search-results hidden' });
  const wrap = el('div', { class: 'campus-search-wrap' }, input, list);
  parent.append(wrap);
  let items = [];

  const render = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      list.classList.add('hidden');
      return;
    }
    const hits = items.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 12);
    list.replaceChildren(
      ...(hits.length ? hits : [null]).map((b) =>
        b
          ? el(
              'li',
              {},
              el(
                'button',
                {
                  type: 'button',
                  onclick: () => {
                    list.classList.add('hidden');
                    input.blur();
                    onPick(b);
                  },
                },
                b.name,
              ),
            )
          : el('li', { class: 'empty' }, '没有找到'),
      ),
    );
    list.classList.remove('hidden');
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') list.querySelector('button')?.click();
    if (e.key === 'Escape') {
      input.value = '';
      render();
      input.blur();
    }
    e.stopPropagation();
  });

  return {
    setItems(list) {
      const seen = new Set();
      items = list
        .filter((b) => b.name && !seen.has(b.name) && seen.add(b.name))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    },
    focus() {
      input.focus();
    },
    dispose() {
      wrap.remove();
    },
  };
}
