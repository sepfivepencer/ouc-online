#!/usr/bin/env node
// 生成 src/data/schoolAliases.json：985/211 等常见高校的中文名、简称、英文名 -> OSM 校园边界。
// 为什么需要：Nominatim 对部分大学的名称索引是坏的（例如「北京航空航天大学」「武汉大学」按名字搜不到，
// 但在附近按 [university] 类别搜索能找到），在中国访问 Nominatim 也经常很慢。
// 内置别名表让这些学校不发请求就能直接选中。
//
// 用法：node scripts/build-school-aliases.mjs   （需要能访问 nominatim.openstreetmap.org，约 1 次/秒，几分钟）
// 每条记录：[校名, 纬度, 经度, 搜索半径(度，可省略)]，坐标只要大致在校园附近即可，结果按名称核对后才写入。
import { writeFileSync } from 'node:fs';
import { APP_USER_AGENT } from '../src/data/http.js';

const SCHOOLS = [
  // 985
  ['北京大学', 39.992, 116.306],
  ['清华大学', 40.0, 116.326],
  ['中国人民大学', 39.97, 116.313],
  ['北京航空航天大学', 39.981, 116.341],
  ['北京理工大学', 39.959, 116.31],
  ['中国农业大学', 40.003, 116.355],
  ['北京师范大学', 39.961, 116.365],
  ['中央民族大学', 39.95, 116.321],
  ['南开大学', 39.103, 117.168],
  ['天津大学', 39.107, 117.172],
  ['大连理工大学', 38.88, 121.528],
  ['东北大学', 41.765, 123.42],
  ['吉林大学', 43.85, 125.3, 0.15],
  ['哈尔滨工业大学', 45.744, 126.632],
  ['复旦大学', 31.298, 121.501],
  ['同济大学', 31.284, 121.503],
  ['上海交通大学', 31.1, 121.43, 0.15],
  ['华东师范大学', 31.13, 121.43, 0.15],
  ['南京大学', 32.08, 118.86, 0.15],
  ['东南大学', 31.97, 118.8, 0.15],
  ['浙江大学', 30.29, 120.11, 0.12],
  ['中国科学技术大学', 31.839, 117.263],
  ['厦门大学', 24.437, 118.098],
  ['山东大学', 36.67, 117.06, 0.12],
  ['中国海洋大学', 36.1, 120.35, 0.25],
  ['武汉大学', 30.537, 114.364],
  ['华中科技大学', 30.513, 114.42],
  ['湖南大学', 28.18, 112.943],
  ['中南大学', 28.17, 112.935],
  ['国防科技大学', 28.218, 112.992],
  ['中山大学', 23.08, 113.34, 0.12],
  ['华南理工大学', 23.1, 113.37, 0.12],
  ['四川大学', 30.6, 104.05, 0.12],
  ['电子科技大学', 30.7, 104.0, 0.12],
  ['重庆大学', 29.58, 106.4, 0.15],
  ['西安交通大学', 34.247, 108.985],
  ['西北工业大学', 34.15, 108.85, 0.15],
  ['西北农林科技大学', 34.268, 108.072],
  ['兰州大学', 36.0, 103.95, 0.2],
  // 211（非 985）
  ['北京交通大学', 39.951, 116.341],
  ['北京工业大学', 39.874, 116.479],
  ['北京科技大学', 39.99, 116.36],
  ['北京化工大学', 39.97, 116.42, 0.1],
  ['北京邮电大学', 39.962, 116.358],
  ['北京林业大学', 40.003, 116.345],
  ['北京中医药大学', 39.97, 116.4, 0.15],
  ['北京外国语大学', 39.955, 116.305],
  ['中国传媒大学', 39.912, 116.553],
  ['中央财经大学', 39.958, 116.343],
  ['对外经济贸易大学', 39.981, 116.425],
  ['中国政法大学', 40.1, 116.3, 0.2],
  ['华北电力大学', 40.09, 116.3, 0.15],
  ['中国矿业大学', 34.21, 117.14, 0.1],
  ['中国石油大学', 36.0, 120.1, 0.15],
  ['中国地质大学', 30.52, 114.4, 0.1],
  ['北京体育大学', 40.025, 116.31],
  ['中央音乐学院', 39.905, 116.355],
  ['天津医科大学', 39.115, 117.193],
  ['河北工业大学', 39.15, 117.1, 0.12],
  ['太原理工大学', 37.85, 112.55, 0.12],
  ['内蒙古大学', 40.81, 111.68, 0.1],
  ['辽宁大学', 41.8, 123.4, 0.15],
  ['大连海事大学', 38.87, 121.53],
  ['东北师范大学', 43.86, 125.33, 0.12],
  ['延边大学', 42.905, 129.48],
  ['哈尔滨工程大学', 45.775, 126.68],
  ['东北农业大学', 45.745, 126.725],
  ['东北林业大学', 45.722, 126.635],
  ['华东理工大学', 31.15, 121.45, 0.12],
  ['东华大学', 31.1, 121.3, 0.15],
  ['上海外国语大学', 31.2, 121.4, 0.15],
  ['上海财经大学', 31.3, 121.5],
  ['上海大学', 31.317, 121.393],
  ['苏州大学', 31.3, 120.64, 0.1],
  ['南京航空航天大学', 31.97, 118.8, 0.15],
  ['南京理工大学', 32.025, 118.855],
  ['河海大学', 32.0, 118.8, 0.15],
  ['江南大学', 31.485, 120.27],
  ['南京农业大学', 32.04, 118.84, 0.1],
  ['中国药科大学', 32.0, 118.85, 0.15],
  ['南京师范大学', 32.1, 118.85, 0.15],
  ['安徽大学', 31.77, 117.18, 0.1],
  ['合肥工业大学', 31.8, 117.25, 0.15],
  ['福州大学', 26.06, 119.2, 0.1],
  ['南昌大学', 28.66, 115.8, 0.1],
  ['郑州大学', 34.81, 113.53, 0.1],
  ['武汉理工大学', 30.52, 114.35, 0.1],
  ['华中师范大学', 30.52, 114.36],
  ['华中农业大学', 30.475, 114.355],
  ['中南财经政法大学', 30.48, 114.4, 0.1],
  ['湖南师范大学', 28.19, 112.94],
  ['暨南大学', 23.13, 113.35, 0.12],
  ['华南师范大学', 23.1, 113.38, 0.12],
  ['广西大学', 22.84, 108.29],
  ['海南大学', 20.06, 110.33],
  ['西南交通大学', 30.7, 104.0, 0.15],
  ['西南财经大学', 30.66, 103.95, 0.15],
  ['西南大学', 29.82, 106.42],
  ['四川农业大学', 30.0, 103.2, 0.3],
  ['贵州大学', 26.44, 106.66, 0.1],
  ['云南大学', 25.0, 102.75, 0.15],
  ['西北大学', 34.2, 108.85, 0.15],
  ['西安电子科技大学', 34.15, 108.9, 0.15],
  ['长安大学', 34.2, 108.95, 0.15],
  ['陕西师范大学', 34.2, 108.9, 0.15],
  ['青海大学', 36.72, 101.75, 0.1],
  ['宁夏大学', 38.5, 106.13, 0.1],
  ['新疆大学', 43.8, 87.6, 0.1],
  ['石河子大学', 44.31, 86.05, 0.1],
  ['西藏大学', 29.65, 91.17, 0.1],
];

const ENDPOINT = 'https://nominatim.openstreetmap.org';
const SCHOOL_TYPES = new Set(['university', 'college']);
let last = 0;
async function get(path, params) {
  const wait = last + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const url = `${ENDPOINT}/${path}?${new URLSearchParams({ format: 'jsonv2', 'accept-language': 'zh-CN', namedetails: '1', addressdetails: '1', ...params })}`;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': APP_USER_AGENT } });
      if (res.ok) return res.json();
    } catch {
      /* 重试 */
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`请求失败：${url}`);
}

// 只用主名称核对（old_name 之类会把「西藏农牧大学」误认成「西藏大学」）
const mainNames = (r) =>
  [r.name, r.namedetails?.name, r.namedetails?.['name:zh'], r.namedetails?.['name:zh-Hans']].filter(Boolean);
// 校名后面跟着这些字的是附属机构、独立学院或分校，不是校园本身
const NOT_CAMPUS = /学院|研究|中心|基地|附属|医院|分校|家属|宿舍|公寓|幼儿园|小学|中学|实验室|园区/;

function score(r, school, box) {
  if (!SCHOOL_TYPES.has(r.type) || r.osm_type === 'node') return null;
  let best = null;
  for (const n of mainNames(r)) {
    if (!n.startsWith(school)) continue;
    const rest = n.slice(school.length).replace(/[()（）\s]/g, '');
    let s;
    if (!rest) s = 20;
    else if (NOT_CAMPUS.test(rest)) continue;
    else if (/^(主校区|本部|校本部|[A-Z]区)$/.test(rest)) s = 15;
    else if (/校区|校园$/.test(rest)) s = 8;
    else continue;
    best = Math.max(best ?? -1, s);
  }
  if (best == null) return null;
  const lat = Number(r.lat),
    lon = Number(r.lon);
  if (lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e) best += 6;
  return best + (r.importance || 0);
}

function pick(list, school, box) {
  const seen = new Set();
  return (
    list
      .filter((r) => !seen.has(r.osm_id) && seen.add(r.osm_id))
      .map((r) => ({ r, s: score(r, school, box) }))
      .filter((x) => x.s != null)
      .sort((a, b) => b.s - a.s)[0]?.r || null
  );
}

const ALIAS_KEYS = [
  'name',
  'name:zh',
  'name:zh-Hans',
  'name:zh-Hant',
  'name:en',
  'int_name',
  'short_name',
  'short_name:zh',
  'short_name:en',
  'alt_name',
  'alt_name:en',
  'official_name',
  'official_name:en',
];

const out = [];
const missing = [];
for (const [school, lat, lon, d = 0.06] of SCHOOLS) {
  const box = { s: lat - d, n: lat + d, w: lon - d, e: lon + d };
  const byName = await get('search', { q: school, limit: '20', countrycodes: 'cn' });
  const nearby = await get('search', {
    q: '[university]',
    viewbox: `${box.w},${box.n},${box.e},${box.s}`,
    bounded: '1',
    limit: '40',
  });
  const hit = pick([...byName, ...nearby], school, box);
  const via = byName.includes(hit) ? 'name' : 'nearby';
  if (!hit) {
    missing.push(school);
    console.log(`✗ ${school}`);
    continue;
  }
  const [s, n, w, e] = hit.boundingbox.map(Number);
  const nd = hit.namedetails || {};
  const aliases = [
    ...new Set(
      ALIAS_KEYS.map((k) => nd[k])
        .filter(Boolean)
        .flatMap((v) => v.split(';'))
        .map((v) => v.trim())
        .filter((v) => v && v !== school),
    ),
  ];
  out.push({
    name: school,
    aliases,
    osm: { type: hit.osm_type, id: hit.osm_id },
    lat: Number(Number(hit.lat).toFixed(6)),
    lon: Number(Number(hit.lon).toFixed(6)),
    bbox: { south: s, north: n, west: w, east: e },
    city:
      hit.address?.city ||
      hit.display_name
        .split(',')
        .map((x) => x.trim())
        .find((x) => /市$/.test(x)) ||
      '',
  });
  console.log(`✓ ${school} -> ${hit.osm_type}/${hit.osm_id} ${hit.name}（${via}）`);
}

writeFileSync(new URL('../src/data/schoolAliases.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`\n写入 ${out.length} 所；未找到 ${missing.length} 所：${missing.join('、')}`);
