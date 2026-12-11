// 皮肤管理：导入 PNG（校验 64×64 / 64×32）、保存到 IndexedDB、切换、默认皮肤。
import * as THREE from 'three';
import { idbGet, idbSet, idbDelete, idbKeys } from '../../data/cache.js';
import { upgradeLegacySkin, detectSlim } from './skinLayout.js';
import { DEFAULT_SKINS, paintDefaultSkin } from './defaultSkins.js';

const ACTIVE_KEY = 'activeSkin';

/** 皮肤像素 -> Three.js 贴图 */
export function textureFromPixels(px) {
  const t = new THREE.DataTexture(new Uint8Array(px.buffer.slice(0)), 64, 64, THREE.RGBAFormat);
  t.flipY = true;
  t.needsUpdate = true;
  return t;
}

/** 皮肤像素 -> PNG dataURL（用于列表缩略图和保存） */
export function pixelsToDataUrl(px) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), 64, 64), 0, 0);
  return c.toDataURL('image/png');
}

/**
 * 读取用户选择的 PNG，校验尺寸，旧格式自动升级。
 * @param {File|Blob} file
 * @returns {Promise<{pixels:Uint8ClampedArray, slim:boolean, legacy:boolean}>}
 */
export async function readSkinFile(file) {
  if (file.type && file.type !== 'image/png') throw new Error('只支持 PNG 图片');
  const bmp = await createImageBitmap(file);
  const { width: w, height: h } = bmp;
  if (w !== 64 || (h !== 64 && h !== 32)) throw new Error(`尺寸是 ${w}×${h}，需要 64×64（或旧格式 64×32）`);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  let pixels = ctx.getImageData(0, 0, w, h).data;
  const legacy = h === 32;
  if (legacy) pixels = upgradeLegacySkin(pixels);
  return { pixels: new Uint8ClampedArray(pixels), slim: !legacy && detectSlim(pixels), legacy };
}

/** 默认皮肤 + 用户导入的皮肤 */
export async function listSkins() {
  const defaults = DEFAULT_SKINS.map((s) => ({ ...s, builtin: true }));
  let custom = [];
  try {
    const keys = await idbKeys('skins');
    custom = (await Promise.all(keys.map((k) => idbGet('skins', k)))).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt);
  } catch { /* 没有 IndexedDB 时只用默认皮肤 */ }
  return [...defaults, ...custom];
}

/** @returns {Promise<{id:string, name:string, slim:boolean, pixels:Uint8ClampedArray}>} */
export async function loadSkin(id) {
  const d = DEFAULT_SKINS.find((s) => s.id === id);
  if (d) return { ...d, pixels: paintDefaultSkin(d.paint) };
  const s = await idbGet('skins', id).catch(() => null);
  if (!s) return loadSkin(DEFAULT_SKINS[0].id);
  return { ...s, pixels: new Uint8ClampedArray(s.pixels) };
}

export async function saveSkin({ name, pixels, slim }) {
  const id = `skin-${Date.now().toString(36)}`;
  await idbSet('skins', id, { id, name: name || '我的皮肤', slim, pixels: new Uint8Array(pixels), createdAt: Date.now() });
  return id;
}

export const deleteSkin = (id) => idbDelete('skins', id);
export async function getActiveSkinId() { return (await idbGet('meta', ACTIVE_KEY).catch(() => null)) || DEFAULT_SKINS[0].id; }
export const setActiveSkinId = (id) => idbSet('meta', ACTIVE_KEY, id).catch(() => {});
