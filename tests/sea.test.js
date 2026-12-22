import { describe, it, expect } from 'vitest';
import { seaLevel, waterline } from '../src/engine/outskirts.js';
import { marineAt, nextTide, marineText, CALM } from '../src/weather/marine.js';
import { fetchHourly, sample, sampleAngle } from '../src/weather/hourly.js';
import { withAir, airLevel, airAt, airText } from '../src/weather/airQuality.js';
import { PRESETS, toParams } from '../src/weather/conditions.js';

const NOW = Date.UTC(2026, 11, 22, 4),
  hours = Array.from({ length: 48 }, (_, i) => i);
const tide = {
  date: '2026-12-22',
  utcOffset: 8,
  values: {
    sea_level_height_msl: hours.map((h) => 1.5 * Math.cos(((h - 5.25) / 12.42) * 2 * Math.PI)),
    wave_height: hours.map(() => 0.4),
    wave_direction: hours.map(() => 135),
    wave_period: hours.map(() => 5),
    sea_surface_temperature: hours.map(() => 7.6),
  },
};

describe('潮汐和海浪', () => {
  it('涨潮时水边线往岸上移，大潮也不淹过干沙滩', () => {
    expect(seaLevel(1)).toBeGreaterThan(seaLevel(-1));
    expect(waterline(seaLevel(1.5))).toBeLessThan(waterline(seaLevel(-1.5)));
    expect(seaLevel(9)).toBeLessThanOrEqual(0.3);
  });
  it('整点之间插值，满潮时刻不受整点限制', () => {
    const m = marineAt(tide, 5.25, NOW);
    expect(m).toMatchObject({ live: true, wave: 0.4, from: expect.closeTo(135, 5) });
    const next = nextTide(tide, 6, NOW);
    expect(next.high).toBe(false);
    expect(next.hour).toBeCloseTo(11.46, 1);
    expect(nextTide(tide, 12, NOW)).toMatchObject({ high: true, hour: expect.closeTo(17.67, 1) });
    expect(marineText(tide, 6, NOW)).toBe('浪高 0.4 米 · 正在退潮，11:28 干潮 · 海水 8°C');
  });
  it('没有数据时是平静的海', () => {
    expect(marineAt(null, 10)).toBe(CALM);
    expect(marineText(null, 10)).toBeNull();
  });
  it('缺一个小时用旁边的，角度跨过正北不绕远路', () => {
    expect(sample([1, null, 3], 0.4)).toBe(1);
    expect(sample([null], 0)).toBeNull();
    expect(sampleAngle([350, 10], 0.5) % 360).toBeCloseTo(0, 5);
  });
  it('接口出错或这里没有海时返回 null', async () => {
    const at = { lat: 40, lon: 116 },
      reply = (body) => async () => ({ ok: true, json: async () => body });
    expect(
      await fetchHourly('https://a.test/x', at, ['w'], {
        fetchFn: reply({ hourly: { time: ['2026-12-22T00:00'], w: [null] } }),
      }),
    ).toBeNull();
    expect(
      await fetchHourly('https://a.test/x', at, ['w'], {
        fetchFn: async () => {
          throw new Error('offline');
        },
      }),
    ).toBeNull();
  });
});

describe('空气质量', () => {
  const clear = toParams(PRESETS.clear.current);
  it('PM2.5 越高看得越近、天越灰；沙尘让天变黄', () => {
    const good = withAir(clear, { pm25: 10, pm10: 20, dust: 0, aod: 0.1 }),
      bad = withAir(clear, PRESETS.smog.air),
      sand = withAir(clear, PRESETS.dust.air);
    expect(good.smog).toBe(0);
    expect(bad.fogFar).toBeLessThan(good.fogFar / 2);
    expect(bad.smog).toBeGreaterThan(0.5);
    expect(sand.dust).toBeGreaterThan(sand.smog);
    expect(withAir(clear, null)).toBe(clear);
  });
  it('分级和文字', () => {
    expect([20, 60, 100, 140, 200, 300].map(airLevel)).toEqual([
      '优',
      '良',
      '轻度污染',
      '中度污染',
      '重度污染',
      '严重污染',
    ]);
    expect(
      airText(
        airAt(
          {
            date: '2026-12-22',
            utcOffset: 8,
            values: { pm2_5: [54], pm10: [80], dust: [150], aerosol_optical_depth: [0.3] },
          },
          0,
          NOW,
        ),
      ),
    ).toBe('PM2.5 54（良） · 沙尘 150');
    expect(airText(null)).toBeNull();
  });
});
