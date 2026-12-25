import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LIMITS,
  buildShowUrl,
  clearShowLink,
  decodeShow,
  encodeShow,
  keepShowLink,
  normalizeShow,
  readShowLink,
  restoreShowLink,
} from '../src/show/link.js';
import { createClock, narrow } from '../src/show/clock.js';
import { FLASH_GAP, KINDS, buildTimeline, readingTime, shotAt } from '../src/show/timeline.js';
import { clockText, countdownText } from '../src/show/stage.js';
import { parseBeijing } from '../src/show/editor.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const START = Date.UTC(2030, 0, 1, 12, 0);
const SHOW = { at: START, sky: ['新年快乐', '烟花🎆'], lines: ['第一句。', '“引号” & <b>尖括号</b>'], song: false };

describe('show link', () => {
  it('puts everything after # and reads it back', () => {
    const url = buildShowUrl(SHOW, 'https://gtaschool.tech/?s=ouc-west#old');
    expect(url).toMatch(/^https:\/\/gtaschool\.tech\/\?lab=fireworks#[\w-]+$/);
    expect(readShowLink(new URL(url))).toEqual({ show: SHOW, broken: false });
  });
  it('keeps old links working', () => {
    // 这个链接已经发出去了。改了格式，这里就会失败：要改回代码，不要改期望值
    expect(decodeShow('WzMxNTU4MzIwLFsi5paw5bm05b-r5LmQIl0sWyLkvaDlpb0iXSwxXQ')).toEqual({
      at: START,
      sky: ['新年快乐'],
      lines: ['你好'],
      song: true,
    });
  });
  it('keeps rehearsals without a start time', () => {
    expect(decodeShow(encodeShow({ ...SHOW, at: null })).at).toBeNull();
  });
  it('tells the editor, a show and a cut-off link apart', () => {
    const at = (search, hash = '') => readShowLink({ search, hash });
    expect(at('')).toBeNull();
    expect(at('?lab=other', '#abc')).toBeNull();
    expect(at('?lab=fireworks')).toEqual({ show: null, broken: false });
    const code = encodeShow(SHOW);
    for (const bad of [code.slice(0, 20), '%E4%BD', '!!!', btoa('null'), btoa('{"a":1}')])
      expect(at('?lab=fireworks', `#${bad}`)).toEqual({ show: null, broken: true });
  });
  it('trims what is too long, drops what is not text', () => {
    const show = normalizeShow({
      at: 'soon',
      sky: ['  ', '一二三四五六七八', 5, '🎂'.repeat(9), 'a', 'b'],
      lines: Array(99).fill('长'.repeat(99)),
    });
    expect(show).toEqual({
      at: null,
      sky: ['一二三四五六', '🎂'.repeat(6), 'a'],
      lines: Array(LIMITS.lines).fill('长'.repeat(LIMITS.lineChars)),
      song: true,
    });
    expect(normalizeShow()).toEqual({ at: null, sky: [], lines: [], song: true });
  });
  it('cleans the address, and finds the show again after logging in', () => {
    const store = new Map();
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    });
    const replaceState = vi.fn();
    vi.stubGlobal('history', { replaceState });
    vi.stubGlobal('location', { href: 'https://gtaschool.tech/?lab=fireworks&style=voxel#abc', hash: '#abc' });
    keepShowLink();
    clearShowLink();
    expect(String(replaceState.mock.calls[0][2])).toBe('https://gtaschool.tech/?style=voxel');
    restoreShowLink();
    restoreShowLink(); // 只换一次
    expect(replaceState.mock.calls.slice(1)).toEqual([[null, '', '?lab=fireworks#abc']]);
  });
});

describe('clock', () => {
  it('narrows whole seconds down to a fraction', () => {
    // 服务器比本机快 12345 毫秒，来回各 40 毫秒
    const samples = Array.from({ length: 12 }, (_, i) => {
      const sent = 1000 + i * 95;
      return { sent, got: sent + 80, date: Math.floor((sent + 40 + 12345) / 1000) * 1000 };
    });
    const { offset, error } = narrow(samples);
    expect(Math.abs(offset - 12345)).toBeLessThanOrEqual(error);
    expect(error).toBeLessThan(120);
  });
  it('trusts the latest answer when servers disagree', () => {
    expect(
      narrow([
        { sent: 0, got: 0, date: 0 },
        { sent: 10, got: 10, date: 60_000 },
      ]).offset,
    ).toBe(60_490);
    expect(narrow([])).toBeNull();
  });
  it('ignores a wrong device clock', async () => {
    vi.setSystemTime(START - 3 * 60e3); // 设备慢了三分钟
    let ticks = 500;
    const server = () => START + ticks;
    const clock = createClock({
      now: () => ticks,
      gap: 0,
      fetchImpl: async () => {
        ticks += 90;
        return { headers: new Headers({ date: new Date(server()).toUTCString() }) };
      },
    });
    expect(clock.error).toBeNull();
    expect(await clock.sync()).toBe(true);
    expect(Math.abs(clock.now() - server())).toBeLessThanOrEqual(clock.error);
    expect(clock.error).toBeLessThan(500);
  });
  it('falls back to the device clock when offline', async () => {
    const clock = createClock({ gap: 0, fetchImpl: () => Promise.reject(new TypeError('offline')) });
    expect(await clock.sync()).toBe(false);
    expect(Math.abs(clock.now() - Date.now())).toBeLessThan(50);
  });
});

describe('timeline', () => {
  const cases = {
    typical: SHOW,
    empty: normalizeShow(),
    full: normalizeShow({ sky: ['一', '二', '三'], lines: Array(LIMITS.lines).fill('字'.repeat(LIMITS.lineChars)) }),
  };
  it('is the same on every device', () => {
    expect(buildTimeline(SHOW)).toEqual(buildTimeline(structuredClone(SHOW)));
  });
  it.each(Object.entries(cases))('is complete and in order: %s', (_, show) => {
    const { duration, bursts, subtitles, notes, shots } = buildTimeline(show);
    for (const list of [bursts, notes, shots, subtitles])
      expect(list.map((e) => e.t)).toEqual(list.map((e) => e.t).toSorted((a, b) => a - b));
    for (const b of bursts) {
      expect([b.t, b.x, b.y, b.z, b.size].every(Number.isFinite)).toBe(true);
      expect(KINDS[b.kind]).toBeDefined();
      expect(b.t + KINDS[b.kind].life).toBeLessThan(duration);
    }
    for (const n of notes) expect(n.t + n.len).toBeLessThan(duration);
    expect(subtitles.map((s) => s.text)).toEqual(show.lines);
    subtitles.forEach((s, i) => expect(s.until).toBeLessThan(subtitles[i + 1]?.t ?? bursts.at(-1).t));
    for (const text of show.sky) expect(bursts.some((b) => b.text === text)).toBe(true);
  });
  it('shows one group of words at a time', () => {
    const words = buildTimeline(cases.full).bursts.filter((b) => b.kind === 'word');
    words.slice(1).forEach((w, i) => expect(w.t - words[i].t).toBeGreaterThan(KINDS.word.life));
  });
  it('never flashes more than three times a second', () => {
    for (const show of Object.values(cases)) {
      const flashes = buildTimeline(show).bursts.filter((b) => b.flash);
      flashes.slice(1).forEach((b, i) => expect(b.t - flashes[i].t).toBeGreaterThanOrEqual(FLASH_GAP - 1e-9));
    }
    expect(1 / FLASH_GAP).toBeLessThan(3);
  });
  it('gives long lines more time', () => {
    expect(readingTime('好')).toBeGreaterThan(3);
    expect(readingTime('字'.repeat(40))).toBeGreaterThan(readingTime('字'.repeat(20)));
  });
  it('moves the camera without jumps', () => {
    const { shots, duration } = buildTimeline(SHOW);
    let before = shotAt(shots, -60);
    expect(before).toEqual(expect.objectContaining({ eye: shots[0].eye, fov: shots[0].fov }));
    for (let t = -60; t < duration + 5; t += 0.1) {
      const now = shotAt(shots, t);
      for (const k of ['eye', 'look']) now[k].forEach((v, i) => expect(Math.abs(v - before[k][i])).toBeLessThan(1.2));
      before = now;
    }
  });
});

describe('times on screen', () => {
  it('counts down', () => {
    expect(countdownText(0.2)).toBe('00:00:01');
    expect(countdownText(3600 * 5 + 61)).toBe('05:01:01');
    expect(countdownText(86400 * 2 + 5)).toBe('2 天 00:00:05');
    expect(countdownText(-3)).toBe('00:00:00');
  });
  it('reads and writes Beijing time wherever the device is', () => {
    expect(parseBeijing('2030-01-01T20:00')).toBe(START);
    expect(parseBeijing('')).toBeNull();
    expect(parseBeijing('2030-13-41T20:00')).toBeNull();
    expect(clockText(START, 'Asia/Shanghai')).toBe('1月1日 20:00');
  });
});
