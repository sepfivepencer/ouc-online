// 学校周边真实记录到的鸟、野花和树种。内置学校用 scripts/nature.py 的快照，其他学校打开时向 iNaturalist 要当月的鸟。
import { lookOf } from './birdLooks.js';

const API = 'https://api.inaturalist.org/v1/observations/species_counts';
const cache = new Map();

/** 没有记录可用时：中国大部分校园都有的几种 */
const COMMON = [
  ['麻雀', 'Passer montanus', 5],
  ['喜鹊', 'Pica serica', 4],
  ['珠颈斑鸠', 'Spilopelia chinensis', 3],
  ['白头鹎', 'Pycnonotus sinensis', 3],
  ['乌鸫', 'Turdus mandarinus', 2],
];

/**
 * 快照里某个月的鸟。记录太少时借用前后一个月的；有海而没记到海鸟时，借全年记录最多的一种海鸟
 * @param {{birds:Record<string, Array<[string, string, number]>>}} nature nature.json
 */
export function snapshotBirds(nature, month, { coast = false } = {}) {
  const at = (m) => nature.birds[((m + 11) % 12) + 1] ?? [];
  const rows = at(month).slice(),
    add = (list, k) => {
      for (const [name, latin, n] of list) if (!rows.some((r) => r[1] === latin)) rows.push([name, latin, n * k]);
    };
  if (rows.length < 6) {
    add(at(month - 1), 0.5);
    add(at(month + 1), 0.5);
  }
  const isSea = (r) => lookOf({ latin: r[1] })?.habit === 'sea';
  if (coast && !rows.some(isSea))
    add(
      Object.values(nature.birds)
        .flat()
        .filter(isSea)
        .sort((a, b) => b[2] - a[2])
        .slice(0, 1),
      1,
    );
  return rows;
}

/** @returns {Promise<Array<[string, string, number, number[]?]>|null>} 当月的鸟：中文名、学名、记录次数、目编号 */
export async function fetchBirds(origin, month, { fetchFn = fetch, timeoutMs = 8000 } = {}) {
  const url = `${API}?${new URLSearchParams({ lat: origin.lat.toFixed(2), lng: origin.lon.toFixed(2), radius: 10, iconic_taxa: 'Aves', month, per_page: 24, locale: 'zh-CN', verifiable: true })}`;
  if (cache.has(url)) return cache.get(url);
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = (await res.json()).results.map(({ count, taxon: t }) => [
      t.preferred_common_name || t.name,
      t.name,
      count,
      t.ancestor_ids,
    ]);
    cache.set(url, list);
    return list;
  } catch (err) {
    console.warn('[鸟类] 获取失败，用常见的几种：', err.message);
    return null;
  }
}

/**
 * 某个月出现的鸟，带长相和权重。记录次数差几十倍，开方后再当权重，少见的也有机会露面。
 * @param {Array<[string, string, number, number[]?]>|null} rows
 * @param {{coast?:boolean, water?:boolean}} here 没有海就不放海鸟，没有水面就不放水鸟
 */
export function birdsFor(rows, { coast = false, water = false } = {}) {
  const pick = (list) =>
    list
      .map(([name, latin, count, orders]) => ({
        name,
        latin,
        weight: Math.sqrt(count),
        look: lookOf({ latin, orders }),
      }))
      .filter(
        (b) =>
          b.look &&
          (b.look.habit !== 'sea' || coast) &&
          (b.look.habit !== 'shore' || coast || water) &&
          (b.look.habit !== 'swim' || water || coast),
      );
  const found = pick(rows ?? []);
  // 记录太少的月份补几种常见的留鸟
  const extra = found.length < 6 ? pick(COMMON).filter((b) => !found.some((f) => f.latin === b.latin)) : [];
  return found.concat(extra.map((b) => ({ ...b, common: true })));
}

// 常见野花的花期和颜色：属名 -> [月份从, 到, 颜色]。只收北方校园里多、花看得见的
const FLOWERS = {
  Orychophragmus: [3, 5, '#a06fd6'],
  Viola: [3, 5, '#8a5fc4'],
  Taraxacum: [3, 10, '#ffd23a'],
  Bothriospermum: [3, 6, '#a9c9f0'],
  Trigonotis: [3, 6, '#b9d4f2'],
  Rehmannia: [4, 6, '#a8566e'],
  Potentilla: [4, 9, '#ffd53a'],
  Oxalis: [4, 10, '#f7dc4a'],
  Calystegia: [5, 9, '#f3b3cf'],
  Convolvulus: [5, 9, '#f6d3e2'],
  Androsace: [3, 5, '#ffffff'],
  Ixeris: [4, 7, '#fff3b8'],
  Crepidiastrum: [4, 10, '#f8dc4a'],
  Gueldenstaedtia: [4, 5, '#a878c8'],
  Lespedeza: [7, 9, '#c06ab0'],
  Ipomoea: [6, 10, '#7a58c8'],
  Commelina: [6, 9, '#3f78d8'],
  Inula: [6, 10, '#ffcf2e'],
  Vicia: [4, 6, '#9a78d0'],
  Astragalus: [4, 7, '#efe3c0'],
  Lythrum: [6, 9, '#c84a9a'],
  Veronica: [3, 5, '#7fa8e8'],
  Trifolium: [5, 10, '#f4f4ee'],
  Erigeron: [5, 10, '#ffffff'],
  Aster: [7, 10, '#b9a6e0'],
  Chrysanthemum: [9, 11, '#f4c8dc'],
  Symphyotrichum: [8, 10, '#d8c4ea'],
  Cirsium: [5, 9, '#b068b8'],
  Sonchus: [5, 10, '#f8d83a'],
  Lactuca: [7, 10, '#f3e88a'],
  Youngia: [4, 9, '#f6d640'],
  Tournefortia: [4, 7, '#ffffff'],
  Medicago: [5, 8, '#8a5fc0'],
  Cerastium: [3, 5, '#ffffff'],
  Amana: [3, 4, '#f6ecec'],
  Corydalis: [3, 4, '#8f9fe0'],
  Leonurus: [6, 9, '#d088b8'],
  Eremogone: [6, 9, '#ffffff'],
  Linaria: [6, 9, '#f6e07a'],
  Erodium: [4, 8, '#c088c8'],
  Hemisteptia: [3, 7, '#c088c0'],
};

/** 当月开着的野花，按记录次数排 @returns {Array<{name:string, colour:string}>} */
export function flowersFor(plants, month, limit = 3) {
  const out = [];
  for (const [name, latin] of plants ?? []) {
    const f = FLOWERS[latin.split(' ')[0]];
    if (!f || month < f[0] || month > f[1] || out.some((q) => q.colour === f[2])) continue;
    out.push({ name, colour: f[2] });
    if (out.length >= limit) break;
  }
  return out;
}

const TREES = {
  evergreen: [
    'Pinus',
    'Juniperus',
    'Platycladus',
    'Picea',
    'Cedrus',
    'Abies',
    'Taxus',
    'Ligustrum',
    'Magnolia',
    'Metasequoia',
  ],
  blossom: ['Prunus', 'Malus', 'Cercis', 'Pyrus', 'Syringa', 'Albizia', 'Paulownia', 'Lagerstroemia'],
  ginkgo: ['Ginkgo'],
  plain: [
    'Broussonetia',
    'Ulmus',
    'Morus',
    'Ailanthus',
    'Koelreuteria',
    'Acer',
    'Salix',
    'Populus',
    'Robinia',
    'Styphnolobium',
    'Sophora',
    'Fraxinus',
    'Platanus',
    'Quercus',
    'Juglans',
    'Celtis',
    'Melia',
    'Dalbergia',
    'Pterocarya',
    'Catalpa',
    'Euonymus',
    'Toona',
  ],
};
/** 周边记录到的树种比例，给没有指定树种的树用；记录不到 40 条就不可靠，返回 null */
export function treeMix(plants) {
  const mix = { plain: 0, evergreen: 0, ginkgo: 0, blossom: 0 };
  let n = 0;
  for (const [, latin, count] of plants ?? [])
    for (const [kind, genera] of Object.entries(TREES))
      if (genera.includes(latin.split(' ')[0])) {
        mix[kind] += count;
        n += count;
      }
  return n < 40 ? null : Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, v / n]));
}
