import { afterEach, describe, expect, it, vi } from 'vitest';
import { entryScript, isOutdated, reloadInto, rememberSchool, takePendingSchool } from '../src/app/siteVersion.js';

const page = (hash) =>
  `<head><link rel="stylesheet" href="/assets/index-Css1.css"><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head>`;

/** 页面自己是 mine 版本，线上返回 respond() */
function site(mine, respond) {
  vi.stubGlobal('document', { head: { innerHTML: mine } });
  vi.stubGlobal('location', { pathname: '/', reload: vi.fn() });
  vi.stubGlobal('fetch', vi.fn(respond));
}
const html =
  (body, status = 200) =>
  async () =>
    new Response(body, { status });

afterEach(() => vi.unstubAllGlobals());

describe('entryScript', () => {
  it('finds the hashed entry, also under a sub path', () => {
    expect(entryScript(page('C-3UMU8m'))).toBe('/assets/index-C-3UMU8m.js');
    expect(entryScript('<script type="module" src="/ouc-online/assets/index-a_b.js">')).toBe(
      '/ouc-online/assets/index-a_b.js',
    );
  });
  it('ignores the dev page and unrelated pages', () => {
    expect(entryScript('<script type="module" src="/src/main.js"></script>')).toBeNull();
    expect(entryScript('<script src="https://wifi.example/login.js"></script>')).toBeNull();
  });
});

describe('isOutdated', () => {
  it('compares this page with the live one', async () => {
    site(page('old'), html(page('new')));
    expect(await isOutdated()).toBe(true);
    site(page('same'), html(page('same')));
    expect(await isOutdated()).toBe(false);
  });
  it('is false when the live page cannot be read', async () => {
    site(page('old'), html(page('new'), 503));
    expect(await isOutdated()).toBe(false);
    site(page('old'), html('<html>请先登录 Wi-Fi</html>'));
    expect(await isOutdated()).toBe(false);
    site(page('old'), async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await isOutdated()).toBe(false);
  });
  it('gives up after the timeout', async () => {
    site(
      page('old'),
      (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    expect(await isOutdated({ timeout: 10 })).toBe(false);
  });
  it('does not ask in dev mode', async () => {
    site('<script type="module" src="/src/main.js"></script>', html(page('new')));
    expect(await isOutdated()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('reopening after the reload', () => {
  it('hands the school over exactly once', () => {
    const store = new Map();
    site(page('old'), html(page('new')));
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    });
    expect(reloadInto({ id: 'ouc-west', name: '海大' })).toBe(true);
    expect(location.reload).toHaveBeenCalledOnce();
    expect(takePendingSchool()).toEqual({ school: { id: 'ouc-west', name: '海大' }, updated: true });
    expect(takePendingSchool()).toBeNull();
  });
  it('also comes back to the school after leaving to log in', () => {
    const store = new Map();
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    });
    rememberSchool({ id: 'ouc-west' });
    expect(takePendingSchool()).toEqual({ school: { id: 'ouc-west' }, updated: false });
    expect(takePendingSchool()).toBeNull();
  });
  it('stays on the page when storage is blocked', () => {
    site(page('old'), html(page('new')));
    vi.stubGlobal('sessionStorage', {
      setItem() {
        throw new Error('blocked');
      },
    });
    expect(reloadInto({ id: 'x' })).toBe(false);
    expect(location.reload).not.toHaveBeenCalled();
  });
});
