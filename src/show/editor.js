// 填写页：写好开场时间、夜空里的字和字幕，生成一条链接。写的内容只留在这台设备的浏览器里，不上传。
import { el, toast } from '../app/ui.js';
import { safeStorage } from '../app/account.js';
import { LIMITS, buildShowUrl, normalizeShow } from './link.js';
import { buildTimeline } from './timeline.js';

const DRAFT = 'show-draft';
/** 北京时间比 UTC 早 8 小时，没有夏令时 */
const BEIJING = 8 * 3600e3;

/** 输入框里的「2027-01-01T20:00」按北京时间算 @returns {number|null} UTC 毫秒 */
export function parseBeijing(text) {
  const ms = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? Date.parse(`${text.slice(0, 16)}Z`) : NaN;
  return Number.isNaN(ms) ? null : ms - BEIJING;
}

const duration = (s) => `${Math.floor(s / 60)} 分 ${Math.round(s % 60)} 秒`;

/**
 * @param {{onTry:(show:import('./link.js').Show)=>void, onClose:()=>void, broken?:boolean}} opts
 *   onTry：点了试放；broken：是从一条读不出来的演出链接进来的
 */
export function openShowEditor({ onTry, onClose, broken = false }) {
  const storage = safeStorage();
  let draft = {};
  try {
    draft = JSON.parse(storage.getItem(DRAFT)) ?? {};
  } catch {
    // 草稿坏了就从空白开始
  }
  const at = el('input', { type: 'datetime-local', class: 'show-input', 'aria-label': '开场时间（北京时间）' }),
    sky = Array.from({ length: LIMITS.sky }, (_, i) =>
      el('input', {
        type: 'text',
        class: 'show-input',
        maxlength: LIMITS.skyChars,
        placeholder: ['例如：新年快乐', '第二组（可以不填）', '压轴时出现（可以不填）'][i],
        'aria-label': `夜空里的字，第 ${i + 1} 组`,
      }),
    ),
    lines = el('textarea', {
      class: 'show-input',
      rows: 8,
      placeholder: '一行一句，演出时一句一句出现',
      'aria-label': '字幕',
    }),
    song = el('input', { type: 'checkbox' }),
    note = el('p', { class: 'show-note', role: 'status' }),
    url = el('input', { type: 'text', class: 'share-url hidden', readonly: '', 'aria-label': '演出链接' });
  at.value = draft.at ?? '';
  sky.forEach((input, i) => (input.value = draft.sky?.[i] ?? ''));
  lines.value = draft.lines ?? '';
  song.checked = draft.song ?? true;

  const rows = () => lines.value.split('\n');
  /** 填好的内容；withTime 为 false 时用来试放 */
  const read = (withTime) =>
    normalizeShow({
      at: withTime ? parseBeijing(at.value) : null,
      sky: sky.map((i) => i.value),
      lines: rows(),
      song: song.checked,
    });
  function update() {
    storage.setItem(
      DRAFT,
      JSON.stringify({ at: at.value, sky: sky.map((i) => i.value), lines: lines.value, song: song.checked }),
    );
    url.classList.add('hidden');
    const show = read(true),
      written = rows().filter((s) => s.trim()),
      long = written.findIndex((s) => [...s.trim()].length > LIMITS.lineChars);
    const parts = [`全长约 ${duration(buildTimeline(show).duration)}。`];
    if (long >= 0) parts.push(`第 ${long + 1} 句超过 ${LIMITS.lineChars} 个字，后面的会被裁掉，请分成两行。`);
    if (written.length > LIMITS.lines) parts.push(`最多 ${LIMITS.lines} 句，后面的不会出现。`);
    if (show.at !== null && new Date(show.at).getTimezoneOffset() !== -480)
      parts.push(
        `开场时你这里是 ${new Date(show.at).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}。`,
      );
    if (show.at !== null && show.at < Date.now()) parts.push('这个开场时间已经过了。');
    note.textContent = parts.join('');
  }
  async function copy() {
    const show = read(true);
    if (show.at === null) {
      toast('先填开场时间');
      at.focus();
      return;
    }
    url.value = buildShowUrl(show);
    url.classList.remove('hidden');
    try {
      await navigator.clipboard.writeText(url.value);
      toast('链接已复制。先自己打开看一遍，再发出去', 6000);
    } catch {
      url.focus();
      url.select();
    }
  }

  const field = (label, hint, ...inputs) =>
    el('fieldset', { class: 'show-field' }, el('legend', {}, label), hint && el('small', {}, hint), ...inputs);
  const close = () => {
    backdrop.remove();
    window.removeEventListener('keydown', onEsc, true);
  };
  const leave = () => {
    close();
    onClose();
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') leave();
  };
  const backdrop = el(
    'div',
    { class: 'modal-backdrop' },
    el(
      'div',
      { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '烟花演出' },
      el(
        'header',
        { class: 'modal-head' },
        el('h2', {}, '🎆 做一场烟花演出'),
        el(
          'button',
          { type: 'button', class: 'modal-close', title: '关闭（Esc）', 'aria-label': '关闭', onclick: leave },
          '×',
        ),
      ),
      el(
        'div',
        { class: 'modal-body show-form', oninput: update },
        broken
          ? el('p', { class: 'show-warn' }, '这条演出链接不完整，可能没有复制全。请让发给你的人重新发一次。')
          : null,
        field('开场时间（北京时间）', '所有人在同一秒开场。', at),
        field('夜空里的字', `用烟花拼出来，每组最多 ${LIMITS.skyChars} 个字。`, ...sky),
        field('字幕', `每句最多 ${LIMITS.lineChars} 个字，最多 ${LIMITS.lines} 句。`, lines),
        el('label', { class: 'show-check' }, song, ' 出现第一组字时放生日歌的旋律'),
        note,
        el(
          'div',
          { class: 'show-actions' },
          el(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: () => {
                close();
                onTry(read(false));
              },
            },
            '▶ 试放一遍',
          ),
          el('button', { type: 'button', class: 'btn primary', onclick: copy }, '🔗 复制链接'),
        ),
        url,
        el(
          'small',
          {},
          '内容只写在链接里，不会上传，网站的代码里也没有。拿到链接的人就能看到，所以当天再发。草稿只存在这台设备上。',
        ),
      ),
    ),
  );
  window.addEventListener('keydown', onEsc, true);
  document.body.append(backdrop);
  update();
}
