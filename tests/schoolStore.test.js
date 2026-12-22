import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Node 里没有 IndexedDB，用内存里的 Map 代替浏览器缓存
const saved = vi.hoisted(() => new Map());
vi.mock('../src/data/cache.js', () => ({
  getCachedCampus: async (id) => saved.get(id) ?? null,
  putCachedCampus: async (campus) => void saved.set(campus.id, campus),
  getCachedRaw: async () => null,
  putCachedRaw: async () => {},
  pushRecent: async () => {},
}));

import { openSchool } from '../src/app/schoolStore.js';

const onSite = JSON.parse(readFileSync(new URL('../data/schools/tsinghua/campus.json', import.meta.url), 'utf8'));
const TSINGHUA = { id: 'tsinghua', name: '清华大学' };

describe('打开学校时先读哪份数据', () => {
  beforeEach(() => saved.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('内置学校更新后，以前打开过的人也能看到新数据', async () => {
    saved.set('tsinghua', { ...onSite, name: '旧数据' });
    vi.stubGlobal('fetch', async () => Response.json({ ...onSite, name: '新数据' }));
    expect((await openSchool(TSINGHUA)).name).toBe('新数据');
    expect(saved.get('tsinghua').name).toBe('新数据');
  });

  it('断网或文件已被新版本删掉时，内置学校用上次存下的数据', async () => {
    saved.set('tsinghua', { ...onSite, name: '上次的数据' });
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await openSchool(TSINGHUA)).name).toBe('上次的数据');
    vi.stubGlobal('fetch', async () => new Response('Not Found', { status: 404 }));
    expect((await openSchool(TSINGHUA)).name).toBe('上次的数据');
  });

  it('其他学校有缓存就不联网', async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    saved.set('r123', { ...onSite, id: 'r123', name: '某大学' });
    expect((await openSchool({ id: 'r123', name: '某大学' })).name).toBe('某大学');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('下载内置数据时点取消，抛出取消错误，不写缓存', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      (url, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const opening = openSchool(TSINGHUA, { signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(saved.size).toBe(0);
  });
});
