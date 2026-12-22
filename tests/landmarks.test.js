import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { parseVox, mergeModels } from '../src/landmarks/vox.js';
import { validateManifest, checkVoxSpec } from '../src/landmarks/manifest.js';
import { prepareLandmark, findClearedBuildings, loadLandmarkVox } from '../src/landmarks/place.js';
import { buildWorld } from '../src/engine/buildWorld.js';
import { createProjection } from '../src/data/projection.js';
import { makeConfig } from '../src/engine/config.js';
import { typeName } from '../src/engine/palette.js';

const buf = (p) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const auditorium = buf('data/landmarks/tsinghua/auditorium.vox');
const template = buf('data/landmarks/template.vox');
const manifest = JSON.parse(readFileSync('data/landmarks/tsinghua/manifest.json', 'utf8'));
const entry = manifest.landmarks[0];
const cfg = makeConfig();
const rect = (x0, z0, x1, z1) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** 一个只有一栋长方体的 .vox（单模型，没有场景图），用来测旋转 */
function boxVox(X, Y, Z, color = 82) {
  const n = X * Y * Z;
  const size = 12 + 12,
    xyzi = 12 + 4 + n * 4,
    rgba = 12 + 1024;
  const b = new ArrayBuffer(8 + 12 + size + xyzi + rgba);
  const dv = new DataView(b);
  const u8 = new Uint8Array(b);
  let p = 0;
  const id = (s) => {
    for (let i = 0; i < 4; i++) u8[p++] = s.charCodeAt(i);
  };
  const i32 = (v) => {
    dv.setInt32(p, v, true);
    p += 4;
  };
  id('VOX ');
  i32(150);
  id('MAIN');
  i32(0);
  i32(size + xyzi + rgba);
  id('SIZE');
  i32(12);
  i32(0);
  i32(X);
  i32(Y);
  i32(Z);
  id('XYZI');
  i32(4 + n * 4);
  i32(0);
  i32(n);
  for (let z = 0; z < Z; z++)
    for (let y = 0; y < Y; y++)
      for (let x = 0; x < X; x++) {
        u8[p++] = x;
        u8[p++] = y;
        u8[p++] = z;
        u8[p++] = color;
      }
  id('RGBA');
  i32(1024);
  i32(0);
  p += 1024;
  return b;
}

describe('vox parser', () => {
  it('reads both models and their scene-graph placement', () => {
    const v = parseVox(auditorium);
    expect(v.models.map((m) => [m.name, m.size])).toEqual([
      ['auditorium', [32, 46, 30]],
      ['lawn', [72, 150, 10]],
    ]);
    const m = mergeModels(v);
    expect([m.W, m.D]).toEqual([72, 196]);
    expect(m.count).toBe(v.models.reduce((n, x) => n + x.xyzi.length / 4, 0));
  });
  it('ignores _guide models in the template', () => {
    const m = mergeModels(parseVox(template));
    expect(m.models).toEqual(['building']);
    expect(m.H).toBe(1);
  });
  it('rejects garbage', () => {
    expect(() => parseVox(new ArrayBuffer(32))).toThrow(/VOX/);
  });
});

describe('spec checks', () => {
  it('accepts the sample manifest and model', () => {
    expect(validateManifest(manifest)).toEqual([]);
    const { warnings } = loadLandmarkVox(entry, auditorium);
    expect(warnings).toEqual([]);
  });
  it('flags bad manifests', () => {
    const errs = validateManifest({
      schoolId: 'x',
      landmarks: [
        { ...entry, heading: 400 },
        { ...entry, file: 'A B.vox' },
      ],
    });
    expect(errs.length).toBeGreaterThanOrEqual(3); // heading、文件名、重复 id
  });
  it('warns about missing palette and empty ground layer', () => {
    const b = boxVox(4, 4, 4);
    const parsed = parseVox(b);
    parsed.palette = null;
    expect(checkVoxSpec(parsed, mergeModels(parsed), 10).join()).toMatch(/调色板/);
  });
});

describe('placement', () => {
  const proj = createProjection({ lat: entry.lat, lon: entry.lon });
  const merged = mergeModels(parseVox(auditorium));
  const upright = { ...entry, heading: 0 };
  it('anchors the bottom centre on the lat/lon point', () => {
    const lm = prepareLandmark(upright, merged, proj, cfg);
    expect(lm.box).toMatchObject({ x0: -36, x1: 36, z0: -98, z1: 98 });
    expect(lm.footprint.mask.reduce((a, b) => a + b, 0)).toBeGreaterThan(72 * 150);
    // 礼堂在北（-z），草坪在南（+z）；最高点在礼堂
    const { y, z } = lm.blocks;
    let topZ = 0,
      top = -1;
    for (let k = 0; k < y.length; k++)
      if (y[k] > top) {
        top = y[k];
        topZ = z[k];
      }
    expect(top).toBe(merged.H - 1);
    expect(topZ).toBeLessThan(-40);
    // z=0 层就是地面层 y=0
    expect(Math.min(...y)).toBe(0);
  });
  it('rotates by heading clockwise (90 = front faces west)', () => {
    const box = mergeModels(parseVox(boxVox(10, 4, 2)));
    const a = prepareLandmark({ ...entry, heading: 0 }, box, proj, cfg);
    expect(a.footprint.w - 1).toBeGreaterThanOrEqual(10);
    const b = prepareLandmark({ ...entry, heading: 90 }, box, proj, cfg);
    // 东西向 10 米的长条转 90° 后变成南北向
    let cols = 0;
    b.footprint.mask.forEach((v) => (cols += v));
    expect(cols).toBe(40);
    expect(b.box.z1 - b.box.z0).toBeGreaterThan(b.box.x1 - b.box.x0);
    const c = prepareLandmark({ ...entry, heading: 30 }, box, proj, cfg);
    let n = 0;
    c.footprint.mask.forEach((v) => (n += v));
    expect(n).toBeGreaterThan(30);
    expect(n).toBeLessThan(52);
  });
  it('applies the offset in metres', () => {
    const lm = prepareLandmark({ ...upright, offset: { east: 5, north: 10, up: 2 } }, merged, proj, cfg);
    expect(lm.box.x0).toBe(-31);
    expect(lm.box.z0).toBe(-108);
    expect(Math.min(...lm.blocks.y)).toBe(2);
  });
});

describe('clearing and full pipeline', () => {
  const campus = {
    version: 1,
    id: 'tsinghua',
    name: '清华',
    origin: { lat: entry.lat, lon: entry.lon },
    attribution: '',
    bounds: { minX: -150, minZ: -150, maxX: 150, maxZ: 150 },
    buildings: [
      { id: 'osm-aud', kind: 'teaching', levels: 4, height: 14, footprint: rect(-15, -95, 15, -55) }, // 被礼堂完全覆盖
      { id: 'edge', kind: 'teaching', levels: 4, height: 14, footprint: rect(32, 0, 52, 20) }, // 重叠 30% 以下
      { id: 'far', kind: 'dormitory', levels: 6, height: 21, footprint: rect(80, 80, 110, 100) },
    ],
    roads: [],
    areas: [],
    waterways: [],
    trees: [],
  };
  it('clears buildings overlapping more than 30%', () => {
    const lm = prepareLandmark(entry, mergeModels(parseVox(auditorium)), createProjection(campus.origin), cfg);
    const cleared = findClearedBuildings(campus.buildings, [lm], cfg);
    expect(cleared.map((c) => c.id)).toEqual(['osm-aud']);
    expect(findClearedBuildings(campus.buildings, [{ ...lm, clearOverlap: 0.1 }], cfg).map((c) => c.id)).toEqual([
      'osm-aud',
      'edge',
    ]);
  });
  it('stamps the landmark and keeps the rest', () => {
    const r = buildWorld(campus, { landmarks: [{ entry, buffer: auditorium }] });
    expect(r.warnings).toEqual([]);
    expect(r.cleared.map((c) => c.id)).toEqual(['osm-aud']);
    expect(r.landmarks[0].blockCount).toBeGreaterThan(19000);
    expect(r.world.surfaceY(0, -75)).toBeGreaterThan(25); // 穹顶
    expect(typeName(r.world.get(0, 0, 60))).not.toBe('air');
    expect(r.buildings.map((b) => b.id).sort()).toEqual(['edge', 'far']);
  });
  it('falls back to generated buildings when a landmark fails to load', () => {
    const r = buildWorld(campus, { landmarks: [{ entry, buffer: new ArrayBuffer(10) }] });
    expect(r.warnings[0]).toMatch(/加载失败/);
    expect(r.cleared).toEqual([]);
    expect(r.buildings).toHaveLength(3);
  });
});

describe('built-in landmark sets', () => {
  for (const school of ['tsinghua', 'ouc-west']) {
    const dir = `data/landmarks/${school}`;
    const list = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
    const campus = JSON.parse(readFileSync(`data/schools/${school}/campus.json`, 'utf8'));

    it(`${school}: manifest is valid and lists every .vox file`, () => {
      expect(validateManifest(list)).toEqual([]);
      expect(list.schoolId).toBe(school);
      expect(list.osm).toBe(`${campus.osm.type}/${campus.osm.id}`);
      expect(list.landmarks.map((l) => l.file).sort()).toEqual(
        readdirSync(dir)
          .filter((f) => f.endsWith('.vox'))
          .sort(),
      );
    });

    it(`${school}: every model follows the spec and replaces the building it stands for`, () => {
      const proj = createProjection(campus.origin);
      const prepared = list.landmarks.map((l) => {
        const { merged, warnings } = loadLandmarkVox(l, buf(`${dir}/${l.file}`));
        expect(warnings, l.id).toEqual([]);
        return prepareLandmark(l, merged, proj, cfg);
      });
      const cleared = new Set(findClearedBuildings(campus.buildings, prepared, cfg).map((c) => c.id));
      for (const l of list.landmarks) if (l.osmId) expect(cleared.has(l.osmId), l.id).toBe(true);
    });
  }
});
