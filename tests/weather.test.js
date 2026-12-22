import { describe, it, expect } from 'vitest';
import { sunDirection, vegetation, dayOfYear, localHours, guessUtcOffset } from '../src/weather/solar.js';
import { toParams, PRESETS, describeCode, beaufort, windName, summary } from '../src/weather/conditions.js';
import { fetchWeather, weatherUrl } from '../src/weather/client.js';

const QD = { lat: 35.77, lon: 120.03, utcOffset: 8 };
const deg = (r) => (r * 180) / Math.PI;

describe('太阳和季节', () => {
  it('青岛夏至正午约 77.7°，冬至约 30.8°，都在南边', () => {
    const s = sunDirection({ ...QD, day: 172, hours: 12 }),
      w = sunDirection({ ...QD, day: 355, hours: 12 });
    expect(deg(s.elevation)).toBeGreaterThan(76);
    expect(deg(s.elevation)).toBeLessThan(79);
    expect(deg(w.elevation)).toBeGreaterThan(29.5);
    expect(deg(w.elevation)).toBeLessThan(32);
    expect(w.z).toBeGreaterThan(0.8);
  });
  it('早上在东边，傍晚在西边，半夜在地平线下', () => {
    expect(sunDirection({ ...QD, day: 80, hours: 8 }).x).toBeGreaterThan(0.5);
    expect(sunDirection({ ...QD, day: 80, hours: 16 }).x).toBeLessThan(-0.5);
    expect(sunDirection({ ...QD, day: 80, hours: 0 }).y).toBeLessThan(0);
  });
  it('方向是单位向量', () => {
    const d = sunDirection({ ...QD, day: 200, hours: 15.3 });
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
  });
  it('四季的植被状态', () => {
    const summer = vegetation(196, 36),
      autumn = vegetation(308, 40),
      winter = vegetation(15, 36),
      spring = vegetation(100, 36);
    expect(summer).toMatchObject({ season: 'summer', leaf: 1, autumn: 0 });
    expect(autumn.ginkgoGold).toBe(1);
    expect(autumn.ginkgoLeaf).toBe(1);
    expect(winter.leaf).toBe(0);
    expect(winter.dry).toBe(1);
    expect(spring.blossom).toBeGreaterThan(0.9);
    expect(vegetation(15, -34).season).toBe('summer');
    expect(vegetation(15, 10).leaf).toBe(1);
  });
  it('按学校时区算日期和时间', () => {
    const t = new Date('2026-12-31T20:00:00Z');
    expect(localHours(t, 8)).toBe(4);
    expect(dayOfYear(t, 8)).toBe(1);
    expect(guessUtcOffset({ country: '中国', origin: { lon: 87 } })).toBe(8);
    expect(guessUtcOffset({ country: 'US', origin: { lon: -122 } })).toBe(-8);
  });
});

describe('天气参数', () => {
  it('所有预设的参数都在范围内', () => {
    for (const p of Object.values(PRESETS)) {
      const r = toParams(p.current);
      for (const k of ['cloud', 'gloom', 'haze', 'rain', 'snow', 'wet', 'snowCover']) {
        expect(r[k]).toBeGreaterThanOrEqual(0);
        expect(r[k]).toBeLessThanOrEqual(1);
      }
      expect(r.fogNear).toBeLessThan(r.fogFar);
    }
  });
  it('雨、雪、雾各自生效', () => {
    expect(toParams(PRESETS.rain.current)).toMatchObject({ snow: 0, thunder: 0 });
    expect(toParams(PRESETS.rain.current).rain).toBeGreaterThan(0.5);
    expect(toParams(PRESETS.snow.current).snowCover).toBeGreaterThan(0.5);
    expect(toParams(PRESETS.fog.current).fogFar).toBeLessThan(400);
    expect(toParams(PRESETS.storm.current).thunder).toBe(1);
    expect(toParams({ weather_code: 0, snow_depth: 0.05 }).snowCover).toBeGreaterThan(0.3); // 雪停了地上还有
  });
  it('风吹向来向的反方向', () => {
    const n = toParams({ weather_code: 0, wind_speed_10m: 36, wind_direction_10m: 0 }).wind; // 北风 10 m/s 往南吹
    expect(n.z).toBeCloseTo(10);
    expect(n.x).toBeCloseTo(0);
    expect(toParams({ weather_code: 0, wind_speed_10m: 36, wind_direction_10m: 90 }).wind.x).toBeCloseTo(-10);
  });
  it('中文说明', () => {
    expect(describeCode(73).label).toBe('中雪');
    expect(beaufort(25)).toBe(4);
    expect(windName(350)).toBe('北风');
    expect(summary({ weather_code: 3, temperature_2m: -2.4, wind_speed_10m: 25, wind_direction_10m: 45 })).toBe(
      '阴 -2°C · 东北风 4 级',
    );
  });
});

describe('实时天气接口', () => {
  const ok = (body) => async () => ({ ok: true, json: async () => body });
  it('只发送两位小数的坐标', () => {
    const u = new URL(weatherUrl(35.7744441, 120.0276135));
    expect(u.searchParams.get('latitude')).toBe('35.77');
    expect(u.searchParams.get('current')).toContain('weather_code');
  });
  it('解析结果，15 分钟内用缓存', async () => {
    let n = 0;
    const fetchFn = async () => {
      n++;
      return ok({ utc_offset_seconds: 28800, current: { weather_code: 3 } })();
    };
    const a = await fetchWeather({ lat: 1, lon: 1 }, { fetchFn, now: 0 });
    expect(a).toMatchObject({ utcOffset: 8, current: { weather_code: 3 } });
    await fetchWeather({ lat: 1, lon: 1 }, { fetchFn, now: 60e3 });
    expect(n).toBe(1);
    await fetchWeather({ lat: 1, lon: 1 }, { fetchFn, now: 16 * 60e3 });
    expect(n).toBe(2);
  });
  it('断网或数据不对时返回 null，不抛错', async () => {
    expect(
      await fetchWeather(
        { lat: 2, lon: 2 },
        {
          fetchFn: async () => {
            throw new Error('offline');
          },
        },
      ),
    ).toBeNull();
    expect(await fetchWeather({ lat: 3, lon: 3 }, { fetchFn: ok({}) })).toBeNull();
  });
});
