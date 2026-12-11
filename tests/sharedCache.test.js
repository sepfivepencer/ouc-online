import { describe, it, expect, vi } from 'vitest';
import { handle, parseParams, looksValid } from '../worker/core.js';
import { fetchFromCache, fetchCampusRaw } from '../src/data/overpass.js';

const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const GOOD = { version: 0.6, elements: [{ type: 'way', id: 1, tags: { building: 'yes' } }] };
const BBOX = 'bbox=36.00000,120.00000,36.01000,120.01000';

function memoryKV() {
  const m = new Map();
  return {
    m,
    async getWithMetadata(k) { const v = m.get(k); return v ? { value: v.value.buffer.slice(0), metadata: v.metadata } : { value: null, metadata: null }; },
    async put(k, value, { metadata } = {}) { m.set(k, { value: new Uint8Array(value), metadata }); }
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
    const r = await handle(new Request(`https://w/osm?${BBOX}`), env, async () => new Response('<html>busy</html>', { status: 200 }));
    expect(r.status).toBe(502);
    expect(env.CAMPUS_CACHE.m.size).toBe(0);
  });
  it('has no upload or other routes', async () => {
    const env = { CAMPUS_CACHE: memoryKV() };
    expect((await handle(new Request(`https://w/osm?${BBOX}`, { method: 'PUT', body: '{}' }), env)).status).toBe(405);
    expect((await handle(new Request('https://w/anything'), env)).status).toBe(404);
  });
});

describe('client uses the shared cache first', () => {
  const school = { id: 'w1', name: '测试大学', lat: 36.005, lon: 120.005, osm: { type: 'way', id: 1 }, bbox: { south: 36, north: 36.01, west: 120, east: 120.01 } };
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
  it('fetchFromCache rejects non-Overpass JSON', async () => {
    await expect(fetchFromCache('https://c', { bbox: school.bbox }, { fetchImpl: async () => new Response('{"x":1}') })).rejects.toThrow();
  });
});
