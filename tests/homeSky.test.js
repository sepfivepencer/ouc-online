import { describe, it, expect } from 'vitest';
import { skyColors, nightness, clockText } from '../src/app/homeSky.js';

describe('首页像素天空', () => {
  it('关键帧上取到原色，午夜首尾一致', () => {
    expect(skyColors(0)).toEqual(skyColors(1 - 1e-9).map((c) => c.map(Math.round)));
    expect(skyColors(0.5)[0]).toEqual([0x4f, 0x9e, 0xe8]);
  });
  it('颜色分量都在 0-255', () => {
    for (let t = 0; t <= 1; t += 0.01)
      for (const c of skyColors(t)) for (const v of c) expect(v >= 0 && v <= 255).toBe(true);
  });
  it('白天无星，深夜满星', () => {
    expect(nightness(0.5)).toBe(0);
    expect(nightness(0.95)).toBe(1);
    expect(nightness(0.26)).toBeGreaterThan(0);
  });
  it('时钟按 10 分钟取整', () => {
    expect(clockText(0)).toBe('00:00');
    expect(clockText(0.5)).toBe('12:00');
    expect(clockText(0.3)).toBe('07:10');
  });
});
