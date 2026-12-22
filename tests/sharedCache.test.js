import { describe, it, expect, vi } from 'vitest';
import { handle, parseParams, looksValid, KEEP_DAYS } from '../worker/core.js';
import { fetchFromCache, fetchCampusRaw, snapBbox } from '../src/data/overpass.js';

const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const GOOD = { version: 0.6, elements: [{ type: 'way', id: 1, tags: { building: 'yes' } }] };
const BBOX = 'bbox=36.00000,120.00000,36.01000,120.01000';

function memoryKV() {
  const m = new Map();
  return {
    m,
    async getWithMetadata(k) {
      const v = m.get(k);
      return v ? { value: v.value.buffer.slice(0), metadata: v.metadata } : { value: null, metadata: null };
    },
    async put(k, value, { metadata, expirationTtl } = {}) {
      m.set(k, { value: new Uint8Array(value), metadata, expirationTtl });
    },
  };
}

describe('shared cache worker', () => {
  it('rejects bad or oversized boxes', () => {
    expect(parseParams(new URL('https://x/osm?bbox=1,2,3')).error).toBeTruthy();
    expect(parseParams(new URL('https://x/osm?bbox=36,120,36.2,120.2')).error).toBeTruthy();
    expect(parseParams(new URL(`https://x/osm?${BBOX}&area=3600012345`)).key).toMatch(/^osm\/v\d+\/3600012345\//);
  });
  it('only accepts real Overpass JSON with buildings', () => {
    expect(looksValid(enc(GOOD))).toBe(true);
    expect(looksValid(enc({ elements: [], remark: 'runtime error: open64' }))).toBe(false);
    expect(looksValid(new TextEncoder().encode('<html>error</html>'))).toBe(false);
  });
  it('downloads once, then serves everyone from KV', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    const overpass = vi.fn(async () => new Response(enc(GOOD)));
    const r1 = await handle(new Request(`https://w/osm?${BBOX}`), env, overpass);
    expect(r1.headers.get('X-Cache')).toBe('MISS');
    const r2 = await handle(new Request(`https://w/osm?${BBOX}`), env, overpass);
    expect(r2.headers.get('X-Cache')).toBe('HIT');
    expect(await r2.json()).toEqual(GOOD);
    expect(overpass).toHaveBeenCalledTimes(1);
  });
  it('does not cache broken answers and returns 502', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    const r = await handle(
      new Request(`https://w/osm?${BBOX}`),
      env,
      async () => new Response('<html>busy</html>', { status: 200 }),
    );
    expect(r.status).toBe(502);
    expect(env.CAMPUS_CACHE.m.size).toBe(0);
  });
  it('has no upload or other routes', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    expect((await handle(new Request(`https://w/osm?${BBOX}`, { method: 'PUT', body: '{}' }), env)).status).toBe(405);
    expect((await handle(new Request('https://w/anything'), env)).status).toBe(404);
  });
});

describe('缓存 Worker 的额度保护', () => {
  const ask = (env, { bbox = BBOX, headers = {} } = {}, overpass = vi.fn(async () => new Response(enc(GOOD)))) =>
    handle(new Request(`https://w/osm?${bbox}`, { headers }), env, overpass);

  it('KV 写不进去时照常返回数据', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = {
      CAMPUS_CACHE: {
        ...memoryKV(),
        async put() {
          throw new Error('KV put() limit exceeded for the day.');
        },
      },
    };
    const r = await ask(env);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(GOOD);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('范围只差一点点时共用同一份缓存', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    const overpass = vi.fn(async () => new Response(enc(GOOD)));
    await ask(env, { bbox: 'bbox=36.00012,120.00034,36.00981,120.00977' }, overpass);
    const r = await ask(env, { bbox: 'bbox=36.00008,120.00041,36.00990,120.00969' }, overpass);
    expect(r.headers.get('X-Cache')).toBe('HIT');
    expect(overpass).toHaveBeenCalledOnce();
    const [saved] = env.CAMPUS_CACHE.m.values();
    expect(saved.expirationTtl).toBe(KEEP_DAYS * 86400);
  });
  it('重新下载太多次返回 429，已经缓存的不受影响，有旧数据时先给旧的', async () => {
    const kv = memoryKV();
    let left = 1;
    const env = { CAMPUS_CACHE: kv, MISS_LIMITER: { limit: vi.fn(async () => ({ success: left-- > 0 })) } };
    const headers = { 'CF-Connecting-IP': '203.0.113.7' };
    expect((await ask(env, { headers })).status).toBe(200);
    expect(env.MISS_LIMITER.limit).toHaveBeenCalledWith({ key: '203.0.113.7' });

    const overpass = vi.fn();
    const other = 'bbox=37.00000,120.00000,37.01000,120.01000';
    expect((await ask(env, { headers, bbox: other }, overpass)).status).toBe(429);
    expect(overpass).not.toHaveBeenCalled();
    expect((await ask(env, { headers })).headers.get('X-Cache')).toBe('HIT');
    expect(env.MISS_LIMITER.limit).toHaveBeenCalledTimes(2);

    for (const v of kv.m.values()) v.metadata = { cachedAt: '2020-01-01T00:00:00Z' };
    expect((await ask(env, { headers })).headers.get('X-Cache')).toBe('STALE');
  });
  it('只让自己的网页读取', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    for (const origin of ['https://gtaschool.tech', 'http://localhost:5173']) {
      const r = await ask(env, { headers: { Origin: origin } });
      expect(r.status).toBe(200);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe(origin);
      expect(r.headers.get('Vary')).toBe('Origin');
    }
    const overpass = vi.fn();
    for (const origin of ['https://evil.example', 'https://gtaschool.tech.evil.example', 'null']) {
      const r = await ask({ CAMPUS_CACHE: memoryKV() }, { headers: { Origin: origin } }, overpass);
      expect(r.status).toBe(403);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
    expect(overpass).not.toHaveBeenCalled();
  });
});

describe('snapBbox', () => {
  it('只向外扩，最多扩一格', () => {
    expect(snapBbox({ south: 35.77412, west: 120.02891, north: 35.78401, east: 120.0401 })).toEqual({
      south: 35.774,
      west: 120.028,
      north: 35.785,
      east: 120.041,
    });
    expect(snapBbox({ south: -33.8899, west: -70.6612, north: -33.8801, east: -70.6501 })).toEqual({
      south: -33.89,
      west: -70.662,
      north: -33.88,
      east: -70.65,
    });
  });
  it('已经对齐的范围不会再变（网站和 Worker 各算一次，结果必须相同）', () => {
    for (let i = 0; i < 2000; i++) {
      const south = (i * 37) / 1000,
        west = -180 + (i * 163) / 1000;
      const once = snapBbox({ south, west, north: south + 0.0123, east: west + 0.0456 });
      expect(snapBbox(once)).toEqual(once);
    }
  });
});

describe('client uses the shared cache first', () => {
  const school = {
    id: 'w1',
    name: '测试大学',
    lat: 36.005,
    lon: 120.005,
    osm: { type: 'way', id: 1 },
    bbox: { south: 36, north: 36.01, west: 120, east: 120.01 },
  };
  it('reads from the cache and never calls Overpass', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).startsWith('https://cache.example/osm')) return new Response(JSON.stringify(GOOD));
      throw new Error(`unexpected ${url}`);
    });
    const { raw } = await fetchCampusRaw(school, { fetchImpl, cacheUrl: 'https://cache.example' });
    expect(raw).toEqual(GOOD);
  });
  it('falls back to Overpass when the cache is down', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).startsWith('https://cache.example')) return new Response('nope', { status: 502 });
      return new Response(JSON.stringify(GOOD));
    });
    const { raw } = await fetchCampusRaw(school, { fetchImpl, cacheUrl: 'https://cache.example' });
    expect(raw).toEqual(GOOD);
    expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('overpass'))).toBe(true);
  });
  it('网站发出的范围和 Worker 存的键一致', async () => {
    const bbox = { south: 35.774123, west: 120.028917, north: 35.784011, east: 120.040155 };
    let asked;
    await fetchFromCache(
      'https://c',
      { areaId: 3600012345, bbox },
      {
        fetchImpl: async (url) => {
          asked = new URL(url);
          return new Response(JSON.stringify(GOOD));
        },
      },
    );
    expect(asked.searchParams.get('bbox')).toBe('35.774,120.028,35.785,120.041');
    // 还没更新的旧页面发 5 位小数，也落到同一个键
    const old = new URL('https://c/osm?area=3600012345&bbox=35.77412,120.02892,35.78401,120.04016');
    expect(parseParams(asked).key).toBe(parseParams(old).key);
  });
  it('fetchFromCache rejects non-Overpass JSON', async () => {
    await expect(
      fetchFromCache('https://c', { bbox: school.bbox }, { fetchImpl: async () => new Response('{"x":1}') }),
    ).rejects.toThrow();
  });
});

describe('航班转发', () => {
  const reply = {
    now: 5000,
    ac: [
      {
        hex: '1',
        flight: 'CA1234  ',
        lat: 36.1,
        lon: 120.2,
        alt_baro: 33000,
        gs: 450,
        track: 90.4,
        t: 'A320',
        seen_pos: 2.4,
      },
      { hex: '2', flight: 'GND', lat: 36, lon: 120, alt_baro: 'ground', gs: 10, track: 0 },
      { hex: '3', lat: 36, lon: 120, alt_baro: 9000, gs: 300 },
    ],
  };
  it('按半度的格子问，只留在飞的，单位换成米', async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify(reply)));
    const r = await handle(
      new Request('https://w/planes?lat=35.774&lon=120.028', { headers: { Origin: 'https://gtaschool.tech' } }),
      {},
      upstream,
    );
    expect(upstream.mock.calls[0][0]).toBe('https://api.adsb.lol/v2/point/36/120/45');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://gtaschool.tech');
    expect(await r.json()).toEqual({ at: 5000, planes: [['CA1234', 36.1, 120.2, 10058, 231, 90, 'A320', 2]] });
  });
  it('参数不对返回 400，对方出错返回 502', async () => {
    expect((await handle(new Request('https://w/planes?lat=abc&lon=1'), {}, vi.fn())).status).toBe(400);
    expect((await handle(new Request('https://w/planes'), {}, vi.fn())).status).toBe(400);
    expect(
      (await handle(new Request('https://w/planes?lat=36&lon=120'), {}, async () => new Response('', { status: 429 })))
        .status,
    ).toBe(502);
  });
});
