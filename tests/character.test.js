import { describe, it, expect } from 'vitest';
import { partsFor, boxFaces, upgradeLegacySkin, detectSlim } from '../src/app/character/skinLayout.js';
import { paintDefaultSkin, DEFAULT_SKINS } from '../src/app/character/defaultSkins.js';

describe('skin layout', () => {
  it('has 6 parts with classic and slim arms', () => {
    expect(partsFor(false).map((p) => p.name)).toEqual(['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg']);
    expect(partsFor(false)[2].size[0]).toBe(4);
    expect(partsFor(true)[2].size[0]).toBe(3);
  });
  it('unfolds boxes in the standard order', () => {
    const f = boxFaces([0, 0], [8, 8, 8]);
    expect(f[4]).toEqual([8, 8, 16, 16]);   // 正面
    expect(f[2]).toEqual([8, 0, 16, 8]);    // 顶
    expect(f[5]).toEqual([24, 8, 32, 16]);  // 背面
  });
  it('upgrades 64x32 skins by mirroring the right limbs', () => {
    const src = new Uint8ClampedArray(64 * 32 * 4);
    const put = (x, y, v) => { const k = (y * 64 + x) * 4; src[k] = v; src[k + 3] = 255; };
    put(4, 20, 200); // 右腿正面最左列
    const out = upgradeLegacySkin(src);
    expect(out.length).toBe(64 * 64 * 4);
    // 镜像到左腿正面最右列 (20+3, 52)
    expect(out[(52 * 64 + 23) * 4]).toBe(200);
  });
  it('detects slim arms from the transparent column', () => {
    const px = new Uint8ClampedArray(64 * 64 * 4);
    expect(detectSlim(px)).toBe(true);
    px[(20 * 64 + 54) * 4 + 3] = 255;
    expect(detectSlim(px)).toBe(false);
  });
});

describe('default skins', () => {
  it.each(DEFAULT_SKINS.map((s) => [s.paint, s.slim]))('%s covers every base-layer face', (kind, slim) => {
    const px = paintDefaultSkin(kind);
    expect(detectSlim(px), `${kind} slim`).toBe(slim);
    for (const p of partsFor(slim)) {
      for (const [x0, y0, x1, y1] of boxFaces(p.uv, p.size)) {
        const x = Math.min(x0, x1), y = Math.min(y0, y1);
        expect(px[(y * 64 + x) * 4 + 3], `${kind} ${p.name}`).toBe(255);
      }
    }
  });
});
