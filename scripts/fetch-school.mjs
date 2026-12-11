#!/usr/bin/env node
// 预生成内置学校数据：node scripts/fetch-school.mjs <id> "<Nominatim 搜索词>" [--pick N] [--max-extent 3000]
// 输出 data/schools/<id>/campus.json。遵守 Nominatim/Overpass 使用规则（User-Agent、限速）。
import { mkdir, writeFile } from 'node:fs/promises';
import { searchSchools } from '../src/data/nominatim.js';
import { importSchool } from '../src/data/importSchool.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : def; };
const pick = Number(opt('--pick', 0));
const maxExtent = Number(opt('--max-extent', 3000));
const [id, query] = args;
if (!id || !query) {
  console.error('用法: node scripts/fetch-school.mjs <id> "<搜索词>" [--pick N] [--max-extent 米]');
  process.exit(1);
}

const candidates = await searchSchools(query);
candidates.forEach((c, i) => console.log(`${i === pick ? '→' : ' '} [${i}] ${c.name} · ${c.city} · ${c.country} (${c.osm.type}/${c.osm.id})`));
const chosen = candidates[pick];
if (!chosen) { console.error('没有找到候选'); process.exit(1); }

const { campus, clamped, extent } = await importSchool({ ...chosen, id }, { maxExtent, onProgress: console.log });
if (clamped) console.warn(`区域 ${Math.round(extent.width)}×${Math.round(extent.height)} m 超过上限，已裁剪到 ${maxExtent} m`);
const dir = new URL(`../data/schools/${id}/`, import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('campus.json', dir), JSON.stringify(campus));
console.log(`写入 data/schools/${id}/campus.json：${campus.buildings.length} 栋建筑，${campus.roads.length} 条道路，${campus.areas.length} 块面状要素，${campus.trees.length} 棵树`);
