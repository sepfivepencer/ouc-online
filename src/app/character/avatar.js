// 人物形象数据：可选项、预设、随机、保存。只有数据，不涉及 3D。
import { idbDelete, idbGet, idbSet } from '../../data/cache.js';

const KEY = 'avatar';

export const SKIN_TONES = ['#ffcfae', '#f9b98c', '#e99f70', '#c98052', '#96573a', '#613829'];
export const HAIR_COLORS = [
  '#2a2325',
  '#3a2620',
  '#6b412a',
  '#a8703c',
  '#e0b566',
  '#b5482f',
  '#8d8f96',
  '#5b7fd1',
  '#d987a8',
];
export const EYE_COLORS = ['#4a2f22', '#7a5230', '#4c7f5a', '#4f86b8', '#6d7780'];
export const CLOTH_COLORS = [
  '#f4f4f0',
  '#2f3340',
  '#2f5fae',
  '#4fa3d9',
  '#3c9a78',
  '#f0bd3f',
  '#e8804a',
  '#d8463f',
  '#e79ab4',
  '#8a72c4',
  '#9a9fa8',
  '#b89b74',
];

/** 单选项：[值, 显示名]。分享链接存的是第几项，所以新选项只能加在末尾，不能改顺序（COLORS 用到的颜色表也一样） */
export const CHOICES = {
  hair: [
    ['short', '短发'],
    ['part', '中分'],
    ['crop', '寸头'],
    ['curly', '卷发'],
    ['bob', '齐肩短发'],
    ['long', '长发'],
    ['ponytail', '马尾'],
    ['bun', '丸子头'],
  ],
  mouth: [
    ['smile', '微笑'],
    ['grin', '大笑'],
    ['smirk', '坏笑'],
  ],
  brows: [
    ['soft', '自然'],
    ['thick', '浓眉'],
    ['thin', '细眉'],
  ],
  top: [
    ['hoodie', '卫衣'],
    ['jacket', '校服外套'],
    ['tee', 'T 恤'],
    ['shirt', '衬衫领带'],
    ['coat', '白大褂'],
  ],
  bottom: [
    ['pants', '长裤'],
    ['shorts', '短裤'],
    ['skirt', '百褶裙'],
  ],
  hat: [
    ['none', '不戴'],
    ['cap', '棒球帽'],
    ['beanie', '毛线帽'],
    ['headphones', '耳机'],
  ],
  glasses: [
    ['none', '不戴'],
    ['round', '圆框'],
    ['square', '方框'],
    ['sun', '墨镜'],
  ],
  bag: [
    ['none', '不背'],
    ['backpack', '双肩包'],
  ],
};
export const COLORS = {
  skin: SKIN_TONES,
  hairColor: HAIR_COLORS,
  eyeColor: EYE_COLORS,
  topColor: CLOTH_COLORS,
  bottomColor: CLOTH_COLORS,
  shoeColor: CLOTH_COLORS,
  hatColor: CLOTH_COLORS,
  bagColor: CLOTH_COLORS,
};
const FLAGS = ['blush', 'lashes'];

const BASE = {
  skin: SKIN_TONES[1],
  hair: 'short',
  hairColor: HAIR_COLORS[0],
  eyeColor: EYE_COLORS[0],
  brows: 'soft',
  mouth: 'smile',
  blush: true,
  lashes: false,
  top: 'hoodie',
  topColor: '#4fa3d9',
  bottom: 'pants',
  bottomColor: '#2f3340',
  shoeColor: '#f4f4f0',
  hat: 'none',
  hatColor: '#d8463f',
  glasses: 'none',
  bag: 'none',
  bagColor: '#f0bd3f',
};

export const PRESETS = [
  { id: 'hai', name: '小海', ...BASE },
  {
    id: 'lan',
    name: '阿岚',
    ...BASE,
    skin: SKIN_TONES[0],
    hair: 'ponytail',
    hairColor: '#3a2620',
    mouth: 'grin',
    lashes: true,
    top: 'jacket',
    topColor: '#2f5fae',
    bottomColor: '#2f3340',
  },
  {
    id: 'zhou',
    name: '小舟',
    ...BASE,
    hair: 'part',
    glasses: 'round',
    top: 'shirt',
    topColor: '#f4f4f0',
    bottomColor: '#b89b74',
    shoeColor: '#2f3340',
    bag: 'backpack',
    bagColor: '#3c9a78',
  },
  {
    id: 'bei',
    name: '贝贝',
    ...BASE,
    skin: SKIN_TONES[0],
    hair: 'bob',
    hairColor: '#6b412a',
    lashes: true,
    top: 'hoodie',
    topColor: '#e79ab4',
    bottom: 'skirt',
    bottomColor: '#f4f4f0',
    shoeColor: '#e79ab4',
  },
  {
    id: 'chao',
    name: '阿潮',
    ...BASE,
    skin: SKIN_TONES[3],
    hair: 'curly',
    mouth: 'grin',
    brows: 'thick',
    blush: false,
    top: 'tee',
    topColor: '#f0bd3f',
    bottom: 'shorts',
    bottomColor: '#2f5fae',
    hat: 'headphones',
    hatColor: '#d8463f',
  },
  {
    id: 'ke',
    name: '柯博士',
    ...BASE,
    skin: SKIN_TONES[2],
    hair: 'bun',
    lashes: true,
    glasses: 'square',
    blush: false,
    top: 'coat',
    topColor: '#3c9a78',
  },
  {
    id: 'fan',
    name: '小帆',
    ...BASE,
    hair: 'crop',
    mouth: 'smirk',
    hat: 'cap',
    top: 'tee',
    topColor: '#f4f4f0',
    bottomColor: '#4fa3d9',
    shoeColor: '#d8463f',
    bag: 'backpack',
    bagColor: '#2f3340',
  },
  {
    id: 'xue',
    name: '小雪',
    ...BASE,
    skin: SKIN_TONES[4],
    hair: 'long',
    hairColor: '#2a2325',
    lashes: true,
    mouth: 'grin',
    top: 'hoodie',
    topColor: '#8a72c4',
    hat: 'beanie',
    hatColor: '#f4f4f0',
  },
];

/** 补全缺少的字段，丢掉不认识的值（旧版本保存的数据、被改坏的数据都能用） */
export function normalizeAvatar(a) {
  const out = { ...BASE };
  for (const [k, list] of Object.entries(CHOICES)) if (list.some(([v]) => v === a?.[k])) out[k] = a[k];
  for (const k of Object.keys(COLORS)) if (/^#[0-9a-f]{6}$/i.test(a?.[k] ?? '')) out[k] = a[k];
  for (const k of FLAGS) if (typeof a?.[k] === 'boolean') out[k] = a[k];
  return out;
}

export function randomAvatar(rng = Math.random) {
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const a = {};
  for (const [k, list] of Object.entries(CHOICES)) a[k] = pick(list)[0];
  for (const [k, list] of Object.entries(COLORS)) a[k] = pick(list);
  for (const k of FLAGS) a[k] = rng() < 0.5;
  // 配饰多数时候不戴，自然发色更常见
  for (const k of ['hat', 'glasses', 'bag']) if (rng() < 0.55) a[k] = 'none';
  if (rng() < 0.7) a.hairColor = pick(HAIR_COLORS.slice(0, 4));
  return normalizeAvatar(a);
}

/**
 * 分享链接里角色的写法：每个字段存「第几项」，占固定的位数，拼起来每 6 位写成一个字符，一共 10 个字符。
 * 位数都留了余量，以后加选项不影响旧链接；新字段只能加在这个列表末尾。
 */
const CODE_FIELDS = [
  ...[
    ['hair', 4],
    ['mouth', 3],
    ['brows', 3],
    ['top', 4],
    ['bottom', 3],
    ['hat', 4],
    ['glasses', 3],
    ['bag', 2],
  ].map(([key, bits]) => ({ key, bits, values: CHOICES[key].map(([v]) => v) })),
  ...['skin', 'hairColor', 'eyeColor', 'topColor', 'bottomColor', 'shoeColor', 'hatColor', 'bagColor'].map((key) => ({
    key,
    bits: 4,
    values: COLORS[key],
  })),
  ...['blush', 'lashes'].map((key) => ({ key, bits: 1, values: [false, true] })),
];
const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 角色 → 10 个字符，可以直接放进网址 */
export function encodeAvatar(avatar) {
  const a = normalizeAvatar(avatar);
  const bits = CODE_FIELDS.map((f) => Math.max(0, f.values.indexOf(a[f.key])).toString(2).padStart(f.bits, '0')).join(
    '',
  );
  return bits
    .match(/.{6}/g)
    .map((six) => CODE_CHARS[parseInt(six, 2)])
    .join('');
}

/** 10 个字符 → 角色；写法不对时返回 null，不认识的选项换成默认值 */
export function decodeAvatar(code) {
  if (!/^[\w-]{10}$/.test(code ?? '')) return null;
  const bits = [...code].map((c) => CODE_CHARS.indexOf(c).toString(2).padStart(6, '0')).join('');
  const out = {};
  let at = 0;
  for (const f of CODE_FIELDS) out[f.key] = f.values[parseInt(bits.slice(at, (at += f.bits)), 2)];
  return normalizeAvatar(out);
}

/** 这台设备上保存的角色；从来没捏过时返回 null */
export async function savedAvatar() {
  const a = await idbGet('meta', KEY).catch(() => null);
  return a ? normalizeAvatar(a) : null;
}
export const loadAvatar = async () => (await savedAvatar()) ?? normalizeAvatar(PRESETS[0]);
export const saveAvatar = (a) => idbSet('meta', KEY, normalizeAvatar(a)).catch(() => {});
export const clearAvatar = () => idbDelete('meta', KEY).catch(() => {});
