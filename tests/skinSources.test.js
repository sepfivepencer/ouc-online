import { describe, it, expect } from 'vitest';
import { normalizePlayerId, playerSkinUrls, normalizeImageUrl, fetchPlayerSkin, fetchSkinFromUrl } from '../src/app/character/skinSources.js';

const png = (status = 200, type = 'image/png') => new Response(new Uint8Array([137, 80, 78, 71]), { status, headers: { 'content-type': type } });

describe('skin sources', () => {
  it('validates player names and uuids', () => {
    expect(normalizePlayerId(' Steve_01 ')).toBe('Steve_01');
    expect(normalizePlayerId('853C80EF-3C37-49FD-AA49-938B674ADAE6')).toBe('853c80ef3c3749fdaa49938b674adae6');
    expect(normalizePlayerId('ab')).toBeNull();
    expect(normalizePlayerId('bad name')).toBeNull();
    expect(() => playerSkinUrls('x/y')).toThrow();
    expect(playerSkinUrls('Steve')[0]).toBe('https://crafthead.net/skin/Steve');
  });

  it('falls back to the next mirror', async () => {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (url.includes('crafthead')) throw new TypeError('Failed to fetch');
      return png();
    };
    const r = await fetchPlayerSkin('Steve', { fetchImpl });
    expect(r.source).toBe('mc-heads');
    expect(r.blob.type).toBe('image/png');
    expect(seen).toHaveLength(2);
  });

  it('reports every mirror when all fail', async () => {
    await expect(fetchPlayerSkin('Steve', { fetchImpl: async () => png(404) })).rejects.toThrow(/Crafthead.*mc-heads/);
  });

  it('imports from a url and rejects non-images', async () => {
    expect(() => normalizeImageUrl('javascript:alert(1)')).toThrow();
    expect(() => normalizeImageUrl('not a url')).toThrow();
    const r = await fetchSkinFromUrl('https://example.com/skins/My%20Skin.png', { fetchImpl: async () => png(200, '') });
    expect(r.name).toBe('My Skin');
    expect(r.blob.type).toBe('image/png');
    await expect(fetchSkinFromUrl('https://example.com/a.png', { fetchImpl: async () => png(200, 'text/html') })).rejects.toThrow(/不是图片/);
  });
});
