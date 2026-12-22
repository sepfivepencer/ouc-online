import { describe, it, expect } from 'vitest';
import { createProjection } from '../src/data/projection.js';
import { parseCandidates, rankCandidates } from '../src/data/nominatim.js';
import {
  resolveBounds,
  buildQuery,
  areaIdFor,
  fetchOverpass,
  OVERPASS_ENDPOINTS,
  baseName,
  pickCampusBoundary,
} from '../src/data/overpass.js';
import { osmToCampus, estimateLevels, classifyBuilding, parseLength } from '../src/data/osmToCampus.js';
import { stitchRings, polygonArea } from '../src/data/geometry.js';
import { validateCampus } from '../src/data/validateCampus.js';

const origin = { lat: 40.0, lon: 116.32 };
const proj = createProjection(origin);
// 以原点为中心、边长 d 米的正方形（经纬度），用来造 Overpass 测试数据
const square = (cx, cz, d) => {
  const h = d / 2;
  const pts = [
    [cx - h, cz - h],
    [cx + h, cz - h],
    [cx + h, cz + h],
    [cx - h, cz + h],
    [cx - h, cz - h],
  ];
  return pts.map(([x, z]) => proj.toLatLon(x, z));
};

describe('projection', () => {
  it('round-trips lat/lon and points north to -z', () => {
    const p = proj.toLocal(40.001, 116.321);
    expect(p[0]).toBeGreaterThan(80);
    expect(p[1]).toBeLessThan(-100);
    const back = proj.toLatLon(...p);
    expect(back.lat).toBeCloseTo(40.001, 9);
    expect(back.lon).toBeCloseTo(116.321, 9);
  });
});

describe('nominatim', () => {
  it('parses candidates and puts schools first', () => {
    const list = parseCandidates([
      {
        osm_type: 'node',
        osm_id: 1,
        lat: '1',
        lon: '2',
        type: 'cafe',
        name: 'X 咖啡',
        display_name: 'X 咖啡, 城',
        address: { city: '城', country: '国' },
        boundingbox: ['0', '1', '0', '1'],
      },
      {
        osm_type: 'relation',
        osm_id: 7,
        lat: '40',
        lon: '116',
        type: 'university',
        name: 'Y 大学',
        display_name: 'Y 大学',
        address: { town: '镇', country: '国' },
        boundingbox: ['39', '41', '115', '117'],
      },
    ]);
    expect(list[0]).toMatchObject({ id: 'r7', name: 'Y 大学', city: '镇', country: '国', isSchool: true });
    expect(list[1].id).toBe('n1');
  });
});

describe('overpass', () => {
  it('clamps oversized areas around the centre', () => {
    const b = resolveBounds({ lat: 40, lon: 116, bbox: { south: 39.9, north: 40.1, west: 115.9, east: 116.1 } }, 3000);
    expect(b.clamped).toBe(true);
    const r = resolveBounds(
      { lat: 40, lon: 116, bbox: { south: 39.995, north: 40.005, west: 115.995, east: 116.005 } },
      3000,
    );
    expect(r.clamped).toBe(false);
  });
  it('builds area queries for relations and bbox queries otherwise', () => {
    expect(areaIdFor({ type: 'relation', id: 5 })).toBe(3600000005);
    expect(areaIdFor({ type: 'node', id: 5 })).toBe(null);
    const q = buildQuery({ areaId: 3600000005, bbox: { south: 1, west: 2, north: 3, east: 4 } });
    expect(q).toContain('area(3600000005)->.campus');
    expect(q).toContain('node["natural"="tree"]');
    expect(q).toContain('out geom');
  });
});

describe('levels and classification', () => {
  it('prefers building:levels, then height, then estimates', () => {
    expect(estimateLevels({ 'building:levels': '7' }, 100)).toEqual({ levels: 7, estimated: false });
    expect(estimateLevels({ height: '21 m' }, 100)).toEqual({ levels: 6, estimated: false });
    expect(estimateLevels({ building: 'shed' }, 5000).levels).toBe(1);
    expect(estimateLevels({}, 3000).estimated).toBe(true);
    expect(estimateLevels({}, 100, 'dormitory').levels).toBeGreaterThanOrEqual(6);
  });
  it('classifies by tags and names', () => {
    expect(classifyBuilding({ building: 'yes', name: '老图书馆' })).toBe('library');
    expect(classifyBuilding({ building: 'dormitory' })).toBe('dormitory');
    expect(classifyBuilding({ building: 'yes', name: '综合体育馆' })).toBe('sports');
    expect(classifyBuilding({ building: 'university' })).toBe('teaching');
    expect(parseLength('40 ft')).toBeCloseTo(12.19, 1);
  });
});

describe('geometry', () => {
  it('stitches split multipolygon ways into one ring', () => {
    const rings = stitchRings([
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      [
        [0, 0],
        [0, 10],
        [10, 10],
      ],
    ]);
    expect(rings).toHaveLength(1);
    expect(polygonArea(rings[0])).toBeCloseTo(100);
  });
});

describe('osmToCampus', () => {
  const raw = {
    elements: [
      {
        type: 'way',
        id: 1,
        tags: { building: 'university', name: '主楼', 'building:levels': '5', 'roof:shape': 'hipped' },
        geometry: square(0, 0, 40),
      },
      { type: 'way', id: 2, tags: { building: 'yes' }, geometry: square(100, 50, 20) },
      { type: 'way', id: 3, tags: { highway: 'footway' }, geometry: [proj.toLatLon(-50, 0), proj.toLatLon(50, 0)] },
      { type: 'way', id: 4, tags: { leisure: 'pitch', sport: 'soccer' }, geometry: square(-100, -100, 60) },
      { type: 'way', id: 5, tags: { natural: 'water' }, geometry: square(150, -150, 30) },
      { type: 'node', id: 6, tags: { natural: 'tree' }, ...proj.toLatLon(10, 30) },
      { type: 'node', id: 7, tags: { natural: 'tree' }, ...proj.toLatLon(9000, 9000) },
      {
        type: 'relation',
        id: 8,
        tags: { building: 'yes', name: '回字楼' },
        members: [
          { type: 'way', role: 'outer', geometry: square(-150, 150, 50) },
          { type: 'way', role: 'inner', geometry: square(-150, 150, 20) },
        ],
      },
    ],
  };
  const bbox = {
    south: proj.toLatLon(0, 300).lat,
    north: proj.toLatLon(0, -300).lat,
    west: proj.toLatLon(-300, 0).lon,
    east: proj.toLatLon(300, 0).lon,
  };
  const campus = osmToCampus(
    raw,
    { id: 'test-u', name: '测试大学', ...origin, osm: { type: 'relation', id: 9 } },
    { bbox },
  );

  it('produces a schema-valid campus', () => {
    const v = validateCampus(campus);
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
  });
  it('projects buildings into metres', () => {
    const main = campus.buildings.find((b) => b.name === '主楼');
    expect(main).toMatchObject({
      kind: 'teaching',
      levels: 5,
      levelsEstimated: false,
      roofShape: 'hipped',
      height: 17.5,
    });
    expect(polygonArea(main.footprint)).toBeCloseTo(1600, -1);
    expect(campus.buildings.find((b) => b.osmId === 'way/2').levelsEstimated).toBe(true);
    expect(campus.buildings.find((b) => b.name === '回字楼').holes).toHaveLength(1);
  });
  it('keeps roads, areas and in-bounds trees only', () => {
    expect(campus.roads).toHaveLength(1);
    expect(campus.roads[0]).toMatchObject({ kind: 'path', width: 2 });
    expect(campus.areas.map((a) => a.kind).sort()).toEqual(['pitch', 'water']);
    expect(campus.trees).toHaveLength(1);
  });
  it('rejects invalid data', () => {
    expect(validateCampus({ ...campus, buildings: [{ id: 'x' }] }).ok).toBe(false);
  });
});

import { minAreaRect } from '../src/data/geometry.js';
describe('minAreaRect', () => {
  it('finds axis-aligned rectangles', () => {
    const r = minAreaRect([
      [0, 0],
      [40, 0],
      [40, 10],
      [0, 10],
    ]);
    expect(r.angle).toBeCloseTo(0);
    expect(r.width).toBeCloseTo(40);
    expect(r.depth).toBeCloseTo(10);
    expect(r.center).toEqual([20, 5]);
  });
  it('measures rotation clockwise from north', () => {
    const a = (30 * Math.PI) / 180;
    // 东西向 40×10 的长方形，俯视顺时针转 30°
    const pts = [
      [-20, -5],
      [20, -5],
      [20, 5],
      [-20, 5],
    ].map(([x, z]) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]);
    const r = minAreaRect(pts);
    expect(r.angle).toBeCloseTo(30);
    expect(r.width).toBeCloseTo(40);
  });
});

describe('online import robustness', () => {
  const mk = (over) => ({
    id: over.id,
    name: over.name,
    city: '',
    country: '',
    displayName: over.name,
    lat: 0,
    lon: 0,
    bbox: { south: 0, north: 0, west: 0, east: 0 },
    osm: { type: over.type, id: 1 },
    kind: over.kind,
    isSchool: over.isSchool,
  });

  it('ranks matching campus polygons above transit stops', () => {
    const list = [
      mk({ id: 'n1', name: '重庆大学', type: 'node', kind: 'bus_stop', isSchool: false }),
      mk({ id: 'w2', name: '某某学院', type: 'way', kind: 'college', isSchool: true }),
      mk({ id: 'r3', name: '重庆大学（A区）', type: 'relation', kind: 'university', isSchool: true }),
      mk({ id: 'r3', name: '重庆大学（A区）', type: 'relation', kind: 'university', isSchool: true }),
    ];
    const r = rankCandidates(list, '重庆大学');
    expect(r.map((c) => c.id)).toEqual(['r3', 'w2', 'n1']);
  });

  it('strips campus and stop suffixes from names', () => {
    expect(baseName('重庆大学站')).toBe('重庆大学');
    expect(baseName('中国海洋大学(崂山校区)')).toBe('中国海洋大学');
    expect(baseName('兰州大学公交站')).toBe('兰州大学');
  });

  it('picks the nearby campus boundary whose name matches', () => {
    const school = { name: '重庆大学站', lat: 29.57, lon: 106.47 };
    const el = (id, name, lat, lon) => ({
      type: 'way',
      id,
      tags: { name },
      bounds: { minlat: lat - 0.003, maxlat: lat + 0.003, minlon: lon - 0.003, maxlon: lon + 0.003 },
    });
    const hit = pickCampusBoundary(
      [el(1, '四川美术学院', 29.5701, 106.4701), el(2, '重庆大学A区', 29.575, 106.468)],
      school,
    );
    expect(hit.osm).toEqual({ type: 'way', id: 2 });
    expect(pickCampusBoundary([el(3, '别的学校', 29.6, 106.5)], school)).toBeNull();
  });

  it('falls back to the next Overpass server on errors', async () => {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(new URL(url).host);
      if (seen.length === 1)
        return new Response('# 502 Gateway Timeout This Overpass API server is currently at capacity.', {
          status: 502,
        });
      if (seen.length === 2)
        return new Response(
          '<p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file</p>',
          { status: 200 },
        );
      if (seen.length === 3) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ elements: [{ type: 'node', id: 1 }] }), { status: 200 });
    };
    const retries = [];
    const raw = await fetchOverpass('[out:json];', { fetchImpl, onRetry: (m) => retries.push(m) });
    expect(raw.elements).toHaveLength(1);
    expect(seen).toEqual(OVERPASS_ENDPOINTS.map((u) => new URL(u).host));
    expect(retries).toHaveLength(3);
    expect(retries[0]).toMatch(/满载/);
    expect(retries[1]).toMatch(/runtime error/);
    expect(retries[2]).toMatch(/连不上/);
  }, 15000);

  it('waits and retries another round when every server is busy', async () => {
    let calls = 0;
    const fetchImpl = async () =>
      ++calls <= 2 ? new Response('at capacity', { status: 502 }) : new Response('{"elements":[]}');
    const slept = [];
    const retries = [];
    const raw = await fetchOverpass('x', {
      fetchImpl,
      endpoints: ['https://a.example/api', 'https://b.example/api'],
      delaysS: [3],
      sleep: async (ms) => {
        slept.push(ms);
      },
      onRetry: (m) => retries.push(m),
    });
    expect(raw.elements).toEqual([]);
    expect(calls).toBe(3);
    expect(slept).toEqual([1000, 1000, 1000]);
    expect(retries).toContain('地图服务器都很忙，3 秒后第 2 次尝试…');
  }, 15000);

  it('times out a hanging server and moves on', async () => {
    const fetchImpl = (url, { signal }) =>
      url.includes('a.example')
        ? new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
          )
        : Promise.resolve(new Response('{"elements":[]}'));
    const retries = [];
    await fetchOverpass('x', {
      fetchImpl,
      endpoints: ['https://a.example/api', 'https://b.example/api'],
      timeoutMs: 20,
      onRetry: (m) => retries.push(m),
    });
    expect(retries[0]).toMatch(/没有响应/);
  }, 15000);

  it('does not retry a broken query (HTTP 400)', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return new Response('<strong>Error</strong>: line 1: parse error', { status: 400 });
    };
    await expect(
      fetchOverpass('x', { fetchImpl, endpoints: ['https://a.example/api', 'https://b.example/api'] }),
    ).rejects.toThrow(/查询有误.*parse error/);
    expect(calls).toBe(1);
  }, 15000);

  it('reports every server when all fail', async () => {
    const fetchImpl = async () => {
      throw new Error('network down');
    };
    await expect(
      fetchOverpass('x', { fetchImpl, rounds: 1, endpoints: ['https://a.example/api', 'https://b.example/api'] }),
    ).rejects.toThrow(/暂时都不可用[\s\S]*a\.example：network down\n.*b\.example/);
  }, 15000);
});
