import { describe, it, expect } from 'vitest';
import {
  scaleProgress,
  downloadFraction,
  formatBytes,
  abortError,
  isAbortError,
  orAbort,
} from '../src/data/progress.js';
import { fetchOverpass } from '../src/data/overpass.js';
import { importSchool } from '../src/data/importSchool.js';

describe('progress helpers', () => {
  it('maps a sub-step into the parent range', () => {
    const seen = [];
    const p = scaleProgress((t, f) => seen.push([t, f]), 0.6, 1);
    p('a', 0);
    p('b', 0.5);
    p('c', 1);
    p('d');
    p('e', 2);
    expect(seen).toEqual([
      ['a', 0.6],
      ['b', 0.8],
      ['c', 1],
      ['d', undefined],
      ['e', 1],
    ]);
    expect(() => scaleProgress(undefined, 0, 1)('x', 0.5)).not.toThrow();
  });

  it('grows toward but never reaches 1 for unknown-size downloads', () => {
    expect(downloadFraction(0)).toBe(0);
    expect(downloadFraction(2_000_000)).toBeCloseTo(0.632, 2);
    expect(downloadFraction(1e9)).toBeLessThanOrEqual(1);
    expect(downloadFraction(4e6)).toBeGreaterThan(downloadFraction(2e6));
  });

  it('formats bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB');
  });

  it('marks cancellation errors', () => {
    expect(isAbortError(abortError())).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
  });
});

describe('download progress and cancel', () => {
  it('reports downloaded bytes while streaming the Overpass response', async () => {
    const body = JSON.stringify({ elements: Array.from({ length: 200 }, (_, i) => ({ type: 'node', id: i })) });
    const fetchImpl = async () => new Response(body, { status: 200 });
    const bytes = [];
    const raw = await fetchOverpass('x', {
      fetchImpl,
      endpoints: ['https://a.example/api'],
      onBytes: (n) => bytes.push(n),
    });
    expect(raw.elements).toHaveLength(200);
    expect(bytes.at(-1)).toBe(new TextEncoder().encode(body).byteLength);
  });

  it('does not send a request once cancelled and does not try other servers', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return new Response('{}');
    };
    await expect(
      fetchOverpass('x', {
        fetchImpl,
        signal: controller.signal,
        endpoints: ['https://a.example/api', 'https://b.example/api'],
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(0);
  });

  it('orAbort 不等中断不了的步骤，平时原样返回', async () => {
    const controller = new AbortController();
    const waiting = orAbort(new Promise(() => {}), controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    await expect(orAbort(Promise.resolve(1), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const { signal } = new AbortController();
    expect(await orAbort(Promise.resolve(1), signal)).toBe(1);
    await expect(orAbort(Promise.reject(new Error('坏了')), signal)).rejects.toThrow('坏了');
  });

  it('aborts an in-flight import and reports progress in order', async () => {
    const controller = new AbortController();
    const fractions = [];
    const fetchImpl = (url, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        setTimeout(() => controller.abort(), 10);
      });
    const school = {
      id: 'w1',
      name: '测试大学',
      lat: 30,
      lon: 120,
      osm: { type: 'way', id: 1 },
      bbox: { south: 29.99, north: 30.01, west: 119.99, east: 120.01 },
    };
    await expect(
      importSchool(school, {
        fetchImpl,
        signal: controller.signal,
        onProgress: (t, f) => f != null && fractions.push(f),
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fractions.length).toBeGreaterThan(0);
    expect([...fractions].sort((a, b) => a - b)).toEqual(fractions);
  });
});
