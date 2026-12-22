#!/usr/bin/env node
// 预生成内置学校数据，输出 data/schools/<id>/campus.json。遵守 Nominatim/Overpass 使用规则（User-Agent、限速）。
//
//   node scripts/fetch-school.mjs <id> "<搜索词>" [--pick N] [--max-extent 3000]
//
// 网络受限时可以分两步：
//   1) node scripts/fetch-school.mjs <id> "<搜索词>" --query-only   # 只查 Nominatim，写出 Overpass 查询
//      然后在能访问 Overpass 的机器上：curl -d @data/schools/<id>/overpass.query -o raw.json https://overpass-api.de/api/interpreter
//   2) node scripts/fetch-school.mjs <id> --raw raw.json             # 离线转换
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { searchSchools } from '../src/data/nominatim.js';
import { importSchool } from '../src/data/importSchool.js';
import { resolveBounds, areaIdFor, buildQuery } from '../src/data/overpass.js';
import { osmToCampus } from '../src/data/osmToCampus.js';
import { validateCampus } from '../src/data/validateCampus.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : def;
};
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args.splice(i, 1), true) : false;
};
const pick = Number(opt('--pick', 0));
const maxExtent = Number(opt('--max-extent', 3000));
const rawFile = opt('--raw', null);
const queryOnly = flag('--query-only');
const [id, query] = args;
if (!id || (!query && !rawFile)) {
  console.error(
    '用法: node scripts/fetch-school.mjs <id> "<搜索词>" [--pick N] [--max-extent 米] [--query-only] | <id> --raw <overpass.json>',
  );
  process.exit(1);
}
const dir = new URL(`../data/schools/${id}/`, import.meta.url);
await mkdir(dir, { recursive: true });
const schoolFile = new URL('school.json', dir);

let campus;
if (rawFile) {
  const school = JSON.parse(await readFile(schoolFile, 'utf8'));
  const raw = JSON.parse(await readFile(rawFile, 'utf8'));
  const bounds = resolveBounds(school, maxExtent);
  campus = osmToCampus(raw, { ...school, id }, bounds);
  const v = validateCampus(campus);
  if (!v.ok) {
    console.error(v.errors.join('\n'));
    process.exit(1);
  }
} else {
  const candidates = await searchSchools(query);
  candidates.forEach((c, i) =>
    console.log(`${i === pick ? '→' : ' '} [${i}] ${c.name} · ${c.city} · ${c.country} (${c.osm.type}/${c.osm.id})`),
  );
  const chosen = candidates[pick];
  if (!chosen) {
    console.error('没有找到候选');
    process.exit(1);
  }
  await writeFile(schoolFile, JSON.stringify({ ...chosen, id }, null, 2));
  if (queryOnly) {
    const bounds = resolveBounds(chosen, maxExtent);
    if (bounds.clamped)
      console.warn(`区域 ${Math.round(bounds.width)}×${Math.round(bounds.height)} m 超过上限，已裁剪到 ${maxExtent} m`);
    const q = buildQuery({ areaId: bounds.clamped ? null : areaIdFor(chosen.osm), bbox: bounds.bbox });
    await writeFile(new URL('overpass.query', dir), `data=${encodeURIComponent(q)}`);
    console.log(`写入 data/schools/${id}/overpass.query`);
    process.exit(0);
  }
  const r = await importSchool({ ...chosen, id }, { maxExtent, onProgress: console.log });
  if (r.clamped)
    console.warn(
      `区域 ${Math.round(r.extent.width)}×${Math.round(r.extent.height)} m 超过上限，已裁剪到 ${maxExtent} m`,
    );
  campus = r.campus;
}
await writeFile(new URL('campus.json', dir), JSON.stringify(campus));
console.log(
  `写入 data/schools/${id}/campus.json：${campus.buildings.length} 栋建筑，${campus.roads.length} 条道路，${campus.areas.length} 块面状要素，${campus.trees.length} 棵树`,
);
