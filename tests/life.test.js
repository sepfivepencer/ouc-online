import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dayInfo, rhythm, timetableFor, bellBetween, lunarNewYear } from '../src/life/calendar.js';
import { birdsFor, snapshotBirds, flowersFor, treeMix, fetchBirds } from '../src/life/nature.js';
import { createWalkways } from '../src/life/walkways.js';
import { mulberry32 } from '../src/engine/rng.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url)));

describe('校历和作息', () => {
  it('节假日、调休、周末、寒暑假', () => {
    expect(dayInfo('2026-10-01')).toMatchObject({ kind: 'holiday', classes: false });
    expect(dayInfo('2026-10-10')).toMatchObject({ name: '调休上课', classes: true });
    expect(dayInfo('2026-12-22')).toMatchObject({ kind: 'workday', name: '周二', classes: true });
    expect(dayInfo('2026-12-26').kind).toBe('weekend');
    expect(dayInfo('2027-01-25').name).toBe('寒假');
    expect(dayInfo('2026-07-20').name).toBe('暑假');
    expect(dayInfo('2026-10-01', { china: false }).kind).toBe('workday');
  });
  it('正月初一', () => {
    expect([2025, 2026, 2027, 2028].map(lunarNewYear)).toEqual([
      '2025-01-29',
      '2026-02-17',
      '2027-02-06',
      '2028-01-26',
    ]);
  });
  const t = timetableFor('没有整理过的学校'),
    work = dayInfo('2026-12-22'),
    at = (h, day = work) => rhythm(t, day, h);
  it('课间人最多，上课和深夜人少，假期更少', () => {
    expect(at(9.9).crowd).toBeGreaterThan(0.9);
    expect(at(9).crowd).toBeLessThan(0.25);
    expect(at(3).crowd).toBeLessThan(0.05);
    expect(at(12.4, dayInfo('2027-01-25')).crowd).toBeLessThan(0.1);
  });
  it('知道现在第几节、什么时候打铃', () => {
    expect(at(9).text).toBe('周二 · 第一大节上课中，09:50 下课');
    expect(at(12.5).text).toContain('食堂开饭');
    expect(bellBetween(t, work, 9.83, 9.834)).toEqual({ type: '下课', section: 0 });
    expect(bellBetween(t, work, 9.5, 9.6)).toBeNull();
    expect(bellBetween(t, dayInfo('2026-12-26'), 9.83, 9.834)).toBeNull();
  });
});

describe('鸟和植物', () => {
  const thu = read('schools/tsinghua/nature.json'),
    ouc = read('schools/ouc-west/nature.json');
  it('每个月都有鸟，学校没有海就没有海鸟', () => {
    for (let m = 1; m <= 12; m++) {
      const inland = birdsFor(snapshotBirds(thu, m), { water: true }),
        coast = birdsFor(snapshotBirds(ouc, m, { coast: true }), { coast: true });
      expect(inland.length).toBeGreaterThanOrEqual(6);
      expect(inland.some((b) => b.look.habit === 'sea')).toBe(false);
      expect(coast.some((b) => b.look.habit === 'sea')).toBe(true);
    }
  });
  it('候鸟随月份变：雨燕夏天在、冬天不在', () => {
    const has = (m) => birdsFor(snapshotBirds(thu, m), { water: true }).some((b) => b.name === '普通雨燕');
    expect(has(6)).toBe(true);
    expect(has(12)).toBe(false);
  });
  it('花期：四月有诸葛菜，十二月没有花', () => {
    expect(flowersFor(thu.plants, 4).map((f) => f.name)).toContain('诸葛菜');
    expect(flowersFor(thu.plants, 12)).toEqual([]);
  });
  it('树种比例加起来是 1，记录太少时不用', () => {
    expect(Object.values(treeMix(thu.plants)).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(treeMix([['银杏', 'Ginkgo biloba', 3]])).toBeNull();
  });
  it('联网查鸟失败时用常见的几种', async () => {
    const rows = await fetchBirds({ lat: 1, lon: 1 }, 1, {
      fetchFn: async () => {
        throw new Error('offline');
      },
    });
    expect(rows).toBeNull();
    expect(birdsFor(rows).map((b) => b.name)).toContain('麻雀');
  });
});

describe('行人的路网', () => {
  const roads = [
    {
      kind: 'path',
      width: 3,
      points: [
        [0, 0],
        [40, 0],
      ],
    },
    {
      kind: 'path',
      width: 3,
      points: [
        [40, 0],
        [40, 50],
      ],
    },
    {
      kind: 'steps',
      width: 2,
      points: [
        [0, 0],
        [0, 30],
      ],
    },
  ];
  it('走到头接着走下一条路或折返，不会离开路', () => {
    const ways = createWalkways(roads, 1, () => true),
      rng = mulberry32(4),
      w = { line: 0, d: 20, dir: 1 };
    expect(ways.lines).toHaveLength(2);
    const seen = new Set();
    for (let i = 0; i < 4000; i++) {
      ways.advance(w, 0.1, rng);
      expect(w.d).toBeGreaterThanOrEqual(0);
      expect(w.d).toBeLessThanOrEqual(ways.lines[w.line].length);
      seen.add(w.line);
    }
    expect(seen.size).toBe(2);
  });
  it('路全在外面时没有路可走', () => {
    expect(createWalkways(roads, 1, () => false).samples).toEqual([]);
  });
});
