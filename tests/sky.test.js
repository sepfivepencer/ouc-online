import { describe, it, expect } from 'vitest';
import stars from '../data/sky/stars.json';
import { moonAt, decodeStars, skyMatrix, toWorld, equatorial } from '../src/weather/astro.js';
import { fetchStations, lookAt, brightness, nextPass } from '../src/weather/stations.js';
import { flightAt, overhead, compass, fetchFlights, flightText } from '../src/life/flights.js';

const QINGDAO = { lat: 35.774, lon: 120.028 },
  DEG = 180 / Math.PI;

describe('月亮和星星', () => {
  it('满月、新月的时刻和历书一致', () => {
    expect(moonAt(Date.UTC(2026, 11, 24, 1, 28), 36, 120)).toMatchObject({ phase: '满月' });
    expect(moonAt(Date.UTC(2026, 11, 24, 1, 28), 36, 120).lit).toBeGreaterThan(0.995);
    expect(moonAt(Date.UTC(2026, 7, 12, 17, 37), 36, 120).lit).toBeLessThan(0.002);
  });
  it('北极星的高度角等于纬度，方向朝北', () => {
    const [x, y, z] = toWorld(skyMatrix(Date.UTC(2026, 5, 1, 13), 40, 116), equatorial(37.95, 89.26));
    expect(Math.asin(y) * DEG).toBeCloseTo(40, -0.5);
    expect(z).toBeLessThan(-0.7);
    expect(Math.abs(x)).toBeLessThan(0.03);
  });
  it('星表按亮度排，最亮的是天狼星', () => {
    const s = decodeStars(stars);
    expect(stars.count).toBeGreaterThan(5000);
    const flat =
      Object.values(s).find((v) => ArrayBuffer.isView(v) && v.length === stars.count * 3) ?? Object.values(s)[0];
    const sirius = equatorial(101.29, -16.72);
    expect(flat[0] * sirius[0] + flat[1] * sirius[1] + flat[2] * sirius[2]).toBeGreaterThan(0.9999);
  });
});

// 2026-12-21 的轨道根数
const CSS = {
  OBJECT_NAME: 'CSS (TIANHE)',
  OBJECT_ID: '2021-035A',
  EPOCH: '2026-12-21T22:50:28.043808',
  MEAN_MOTION: 15.59375131,
  ECCENTRICITY: 0.00053001,
  INCLINATION: 41.4698,
  RA_OF_ASC_NODE: 260.9007,
  ARG_OF_PERICENTER: 100.6568,
  MEAN_ANOMALY: 259.4868,
  EPHEMERIS_TYPE: 0,
  CLASSIFICATION_TYPE: 'U',
  NORAD_CAT_ID: 48274,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 32249,
  BSTAR: 9.8747902e-5,
  MEAN_MOTION_DOT: 7.695e-5,
  MEAN_MOTION_DDOT: 0,
};

describe('空间站', () => {
  const only = async (url) => ({ ok: url.includes('48274'), status: 404, json: async () => [CSS] });
  it('算得出青岛傍晚的过境，白天看不见', async () => {
    const list = await fetchStations({ fetchFn: only, storage: null });
    expect(list.map((s) => s.name)).toEqual(['中国空间站']);
    const pass = nextPass(list, Date.UTC(2026, 11, 23, 8), QINGDAO, 6);
    expect(new Date(pass.start).toISOString().slice(0, 15)).toBe('2026-12-23T10:3');
    expect(pass.top).toBeGreaterThan(25);
    const look = lookAt(list[0], pass.start + 60e3, QINGDAO);
    expect(look.distance).toBeGreaterThan(380);
    expect(Math.hypot(...look.dir)).toBeCloseTo(1, 5);
    expect(brightness(look, -0.3)).toBeGreaterThan(0.1);
    expect(brightness(look, 0.3)).toBe(0);
  });
  it('存过的轨道半天内不重新下载，下载失败用旧的', async () => {
    const m = new Map(),
      storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    let calls = 0;
    const fetchFn = async (u) => {
      calls++;
      return only(u);
    };
    await fetchStations({ fetchFn, storage, now: 0 });
    calls = 0;
    await fetchStations({ fetchFn, storage, now: 3600e3 });
    expect(calls).toBe(1); // 只有上次没拿到的国际空间站再试一次
    const old = await fetchStations({
      fetchFn: async () => {
        throw new Error('offline');
      },
      storage,
      now: 9 * 3600e3,
    });
    expect(old).toHaveLength(1);
  });
});

describe('航班', () => {
  const plane = {
    callsign: 'CA1234',
    lat: QINGDAO.lat + 0.1,
    lon: QINGDAO.lon,
    alt: 10000,
    speed: 250,
    track: 180,
    type: 'A320',
    at: 0,
  };
  it('按航向和速度往前推算', () => {
    const a = flightAt(plane, 0, QINGDAO),
      b = flightAt(plane, 10e3, QINGDAO);
    expect(a.z).toBeCloseTo(-11119, -2);
    expect(b.z - a.z).toBeCloseTo(2500, 0);
    expect(a.elevation).toBeGreaterThan(40);
  });
  it('只留抬头能看见的，由高到低', () => {
    const far = { ...plane, lat: QINGDAO.lat + 2 },
      near = { ...plane, lat: QINGDAO.lat + 0.01 };
    expect(overhead([plane, far, near], 0, QINGDAO).map((p) => p.flight)).toEqual([near, plane]);
    expect(overhead(null, 0, QINGDAO)).toEqual([]);
    expect(compass(-10)).toBe('北');
    expect(flightText(overhead([plane], 0, QINGDAO)[0])).toBe('CA1234 正从北边飞过，高 10.0 公里，往南飞');
  });
  it('没配置转发或出错时返回 null', async () => {
    expect(await fetchFlights(QINGDAO, { base: '' })).toBeNull();
    expect(
      await fetchFlights(QINGDAO, { base: 'https://w', fetchFn: async () => ({ ok: false, status: 502 }) }),
    ).toBeNull();
    const [f] = await fetchFlights(QINGDAO, {
      base: 'https://w/',
      fetchFn: async (u) => {
        expect(u).toBe('https://w/planes?lat=35.8&lon=120.0');
        return { ok: true, json: async () => ({ at: 10e3, planes: [['MU1', 36, 120, 9000, 230, 90, 'B738', 4]] }) };
      },
    });
    expect(f).toMatchObject({ callsign: 'MU1', at: 6000, speed: 230 });
  });
});
