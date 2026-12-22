// Overpass 原始 JSON -> campus.json（本地米制坐标）
import { createProjection } from './projection.js';
import { polygonArea, openRing, stitchRings, centroid, pointInRing } from './geometry.js';
import { CAMPUS_SCHEMA_VERSION } from './campusSchema.js';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
export const DEFAULT_LEVEL_HEIGHT = 3.5;
/** 转换规则的版本：改了这里的规则就加 1，本地缓存的学校会用存下的原始数据自动重算 */
export const CONVERTER_VERSION = 2;

const round1 = (v) => Math.round(v * 10) / 10;

// ---------- 分类 ----------

/** 建筑类型：决定外墙材质和颜色 */
export function classifyBuilding(tags = {}) {
  const b = tags.building || 'yes';
  const name = `${tags.name || ''} ${tags['name:en'] || ''}`.toLowerCase();
  if (tags.amenity === 'library' || /图书馆|library/.test(name)) return 'library';
  if (
    ['sports_hall', 'sports_centre', 'stadium', 'grandstand', 'gymnasium'].includes(b) ||
    tags.leisure === 'sports_centre' ||
    tags.leisure === 'sports_hall' ||
    /体育馆|体育中心|游泳馆|gym|stadium|sports|arena/.test(name)
  )
    return 'sports';
  if (b === 'dormitory' || /宿舍|公寓|dorm|residence hall/.test(name)) return 'dormitory';
  if (['canteen', 'restaurant'].includes(tags.amenity) || /食堂|餐厅|canteen|dining/.test(name)) return 'canteen';
  if (
    ['university', 'school', 'college', 'kindergarten'].includes(b) ||
    /教学|学院|实验|楼|hall|building|institute|lab|school|college/.test(name)
  )
    return 'teaching';
  if (['office', 'government', 'civic', 'public'].includes(b)) return 'office';
  if (['house', 'residential', 'apartments', 'detached', 'terrace', 'semidetached_house'].includes(b))
    return 'residential';
  return 'other';
}

/**
 * 楼层数：优先 building:levels，其次 height，最后按面积和类型估算。
 * @returns {{levels:number, estimated:boolean}}
 */
export function estimateLevels(tags = {}, area = 0, kind = 'other', levelHeight = DEFAULT_LEVEL_HEIGHT) {
  const lv = parseFloat(tags['building:levels']);
  if (Number.isFinite(lv) && lv >= 1) return { levels: Math.min(120, Math.round(lv)), estimated: false };
  const h = parseLength(tags.height);
  if (h) return { levels: Math.max(1, Math.min(120, Math.round(h / levelHeight))), estimated: false };
  const b = tags.building;
  if (
    [
      'shed',
      'hut',
      'kiosk',
      'garage',
      'garages',
      'toilets',
      'roof',
      'carport',
      'service',
      'container',
      'gatehouse',
      'guardhouse',
    ].includes(b)
  ) {
    return { levels: 1, estimated: true };
  }
  let levels;
  if (area < 60) levels = 1;
  else if (area < 250) levels = 2;
  else if (area < 800) levels = 3;
  else if (area < 2500) levels = 4;
  else if (area < 6000) levels = 5;
  else levels = 6;
  if (kind === 'dormitory') levels = Math.max(levels, 6);
  if (kind === 'residential') levels = Math.min(Math.max(levels, 2), 6);
  if (kind === 'sports') levels = Math.min(levels, 3);
  if (kind === 'canteen') levels = Math.min(levels, 3);
  return { levels, estimated: true };
}

/** '12', '12 m', '40 ft' -> 米 */
export function parseLength(v) {
  if (v == null) return null;
  const m = String(v)
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*(m|ft|')?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!(n > 0)) return null;
  return m[2] && /ft|'/.test(m[2]) ? n * 0.3048 : n;
}

// OSM roof:shape -> 体素屋顶。参考 OSM2World / Arnis 的取值表，少见的形状归到最接近的一种。
const ROOF_MAP = {
  flat: 'flat',
  gabled: 'gabled',
  saltbox: 'gabled',
  hipped: 'hipped',
  side_hipped: 'hipped',
  quadruple_saltbox: 'hipped',
  'half-hipped': 'half_hipped',
  half_hipped: 'half_hipped',
  pyramidal: 'pyramidal',
  cone: 'cone',
  dome: 'dome',
  onion: 'onion',
  skillion: 'skillion',
  round: 'round',
  gambrel: 'gambrel',
  mansard: 'mansard',
};

/** 没有 roof:shape 时按 building=* 给默认屋顶（OSM2World 的做法）；返回 undefined 表示交给体素化按大小判断 */
const DEFAULT_ROOF_BY_TYPE = {
  house: 'gabled',
  detached: 'gabled',
  semidetached_house: 'gabled',
  terrace: 'gabled',
  bungalow: 'gabled',
  cabin: 'gabled',
  hut: 'gabled',
  farm: 'gabled',
  barn: 'gabled',
  farm_auxiliary: 'gabled',
  shed: 'gabled',
  church: 'hipped',
  chapel: 'hipped',
  temple: 'hipped',
  shrine: 'hipped',
  monastery: 'hipped',
  pagoda: 'pyramidal',
  garage: 'flat',
  garages: 'flat',
  carport: 'flat',
  kiosk: 'flat',
  roof: 'flat',
};

export function roofShapeOf(tags = {}) {
  const tagged =
    ROOF_MAP[
      String(tags['roof:shape'] || '')
        .trim()
        .toLowerCase()
    ];
  if (tagged) return { shape: tagged, estimated: false };
  const byType = DEFAULT_ROOF_BY_TYPE[tags.building] || DEFAULT_ROOF_BY_TYPE[tags['building:part']];
  return byType ? { shape: byType, estimated: true } : null;
}

const COMPASS = {
  N: 0,
  NNE: 22.5,
  NE: 45,
  ENE: 67.5,
  E: 90,
  ESE: 112.5,
  SE: 135,
  SSE: 157.5,
  S: 180,
  SSW: 202.5,
  SW: 225,
  WSW: 247.5,
  W: 270,
  WNW: 292.5,
  NW: 315,
  NNW: 337.5,
};
/** roof:direction：'90' 或 'E' -> 0~360 度（坡面朝向） */
export function parseDirection(v) {
  if (v == null) return null;
  const t = String(v).trim().toUpperCase();
  if (t in COMPASS) return COMPASS[t];
  const n = parseFloat(t);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : null;
}

const NAMED_COLOURS = {
  white: '#f2f2f2',
  black: '#222222',
  grey: '#8c8c8c',
  gray: '#8c8c8c',
  silver: '#b8b8b8',
  red: '#a83a2c',
  darkred: '#7a2a22',
  maroon: '#6e2b24',
  brown: '#7a5134',
  orange: '#c8743a',
  yellow: '#d9c45a',
  gold: '#c9a227',
  beige: '#d8c9a3',
  tan: '#c7a77a',
  green: '#3f7a46',
  darkgreen: '#2f5d3a',
  olive: '#6b6b3a',
  blue: '#3b5f9a',
  darkblue: '#2a3f6e',
  lightblue: '#8fb3d9',
  cyan: '#4fa3a8',
  teal: '#2f7f7f',
  pink: '#d99aa5',
  purple: '#6a4a8a',
};
/** building:colour / roof:colour -> '#rrggbb'（不认识的返回 null） */
export function parseColour(v) {
  if (v == null) return null;
  const t = String(v).trim().toLowerCase().replace(/[\s_]/g, '');
  if (NAMED_COLOURS[t]) return NAMED_COLOURS[t];
  let m = t.match(/^#?([0-9a-f]{6})$/);
  if (m) return `#${m[1]}`;
  m = t.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  return null;
}

const ROAD_TYPES = {
  motorway: ['major', 14],
  trunk: ['major', 12],
  primary: ['major', 12],
  secondary: ['major', 10],
  tertiary: ['minor', 8],
  unclassified: ['minor', 6],
  residential: ['minor', 6],
  living_street: ['minor', 5],
  service: ['service', 4],
  pedestrian: ['path', 5],
  footway: ['path', 2],
  path: ['path', 2],
  cycleway: ['path', 2],
  track: ['service', 3],
  bridleway: ['path', 2],
  steps: ['steps', 2],
  corridor: ['path', 2],
};

export function classifyRoad(tags = {}) {
  const t = ROAD_TYPES[tags.highway?.replace(/_link$/, '')];
  if (!t) return null;
  const w = parseLength(tags.width);
  return { kind: t[0], width: w && w < 40 ? w : t[1] };
}

/** 面状要素：草地、水面、运动场…… */
export function classifyArea(tags = {}) {
  const { landuse, leisure, natural, amenity, place, highway } = tags;
  if (natural === 'water' || landuse === 'reservoir' || landuse === 'basin') return 'water';
  if (leisure === 'track') return 'track';
  if (leisure === 'pitch' || leisure === 'stadium')
    return tags.sport === 'athletics' || leisure === 'stadium' ? 'track' : 'pitch';
  if (natural === 'wood' || landuse === 'forest' || natural === 'scrub') return 'forest';
  if (leisure === 'garden' || landuse === 'flowerbed') return 'garden';
  if (natural === 'sand' || natural === 'beach') return 'sand';
  if (amenity === 'parking') return 'parking';
  if (place === 'square' || (highway === 'pedestrian' && tags.area === 'yes')) return 'plaza';
  if (leisure === 'playground') return 'plaza';
  if (
    ['grass', 'meadow', 'recreation_ground', 'village_green'].includes(landuse) ||
    natural === 'grassland' ||
    leisure === 'park' ||
    leisure === 'sports_centre'
  )
    return 'grass';
  return null;
}

const WATERWAY_WIDTH = { river: 12, canal: 8, stream: 3, ditch: 2, drain: 2 };

// ---------- 转换 ----------

/**
 * @param {any} raw Overpass JSON（out geom）
 * @param {{id:string, name:string, city?:string, country?:string, lat:number, lon:number, osm?:{type:string,id:number}}} school
 * @param {{bbox:{south:number,north:number,west:number,east:number}, clamped?:boolean}} bounds
 * @param {{levelHeight?:number}} [opts]
 */
export function osmToCampus(raw, school, bounds, opts = {}) {
  const levelHeight = opts.levelHeight ?? DEFAULT_LEVEL_HEIGHT;
  const proj = createProjection({ lat: school.lat, lon: school.lon });
  const P = (g) => {
    const [x, z] = proj.toLocal(g.lat, g.lon);
    return [round1(x), round1(z)];
  };

  const [minX, maxZ] = proj.toLocal(bounds.bbox.south, bounds.bbox.west);
  const [maxX, minZ] = proj.toLocal(bounds.bbox.north, bounds.bbox.east);
  const box = { minX: round1(minX), minZ: round1(minZ), maxX: round1(maxX), maxZ: round1(maxZ) };
  const margin = 20;
  const inBox = ([x, z]) =>
    x >= box.minX - margin && x <= box.maxX + margin && z >= box.minZ - margin && z <= box.maxZ + margin;
  const anyIn = (pts) => pts.some(inBox);

  const campus = {
    version: CAMPUS_SCHEMA_VERSION,
    id: school.id,
    name: school.name,
    city: school.city || '',
    country: school.country || '',
    ...(school.osm ? { osm: { type: school.osm.type, id: school.osm.id } } : {}),
    origin: { lat: school.lat, lon: school.lon },
    bounds: box,
    clamped: Boolean(bounds.clamped),
    attribution: OSM_ATTRIBUTION,
    fetchedAt: new Date().toISOString(),
    converterVersion: CONVERTER_VERSION,
    buildings: [],
    roads: [],
    areas: [],
    waterways: [],
    trees: [],
  };

  /** 把元素变成若干 {outer, holes}（way 是单个环；relation 走 multipolygon 拼接） */
  const polygonsOf = (el) => {
    if (el.type === 'way') {
      if (!el.geometry || el.geometry.length < 4) return [];
      const pts = el.geometry.map(P);
      const a = pts[0],
        b = pts[pts.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) return [];
      return [{ outer: openRing(pts), holes: [] }];
    }
    if (el.type === 'relation' && el.members) {
      const lines = (role) =>
        el.members
          .filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role)
          .map((m) => m.geometry.map(P));
      const outers = stitchRings(lines('outer'));
      const inners = stitchRings(lines('inner'));
      // 每个 inner 归到包含它第一个点的 outer（简单起见；校园数据里基本够用）
      return outers.map((outer, i) => ({ outer, holes: i === 0 ? inners : [] }));
    }
    return [];
  };

  const seen = new Set();
  for (const el of raw.elements || []) {
    const key = `${el.type}/${el.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tags = el.tags || {};
    const osmId = key;

    if (el.type === 'node') {
      if (tags.natural === 'tree') {
        const p = P(el);
        if (inBox(p)) campus.trees.push(p);
      }
      continue;
    }

    const isPart = !tags.building && tags['building:part'] && tags['building:part'] !== 'no';
    if ((tags.building && tags.building !== 'no') || isPart) {
      polygonsOf(el).forEach((poly, i) => {
        if (poly.outer.length < 3 || !anyIn(poly.outer)) return;
        const area = polygonArea(poly.outer);
        if (area < 4) return;
        const kind = classifyBuilding(tags);
        const { levels, estimated } = estimateLevels(tags, area, kind, levelHeight);
        const roof = roofShapeOf(tags);
        // roof:height 优先，其次 roof:levels；按 Simple 3D Buildings，height 是含屋顶的总高
        const roofH = parseLength(tags['roof:height']) ?? (parseFloat(tags['roof:levels']) * levelHeight || null);
        const h = parseLength(tags.height);
        const wallTop =
          h != null ? Math.max(levelHeight * 0.8, h - (roof && roof.shape !== 'flat' && roofH ? roofH : 0)) : null;
        const minH = parseLength(tags.min_height) ?? (parseFloat(tags['building:min_level']) * levelHeight || 0);
        const b = {
          id: i ? `${osmId}#${i}` : osmId,
          osmId,
          kind,
          levels,
          levelsEstimated: estimated,
          height: round1(wallTop ?? levels * levelHeight),
          footprint: poly.outer,
        };
        if (tags.name) b.name = tags.name;
        if (minH > 0 && minH < b.height) b.minHeight = round1(minH);
        if (roof) {
          b.roofShape = roof.shape;
          if (roof.estimated) b.roofEstimated = true;
        }
        if (roofH > 0 && roofH < 60) b.roofHeight = round1(roofH);
        const dir = parseDirection(tags['roof:direction']);
        if (dir != null) b.roofDirection = dir;
        if (tags['roof:orientation'] === 'across') b.roofAcross = true;
        const rc = parseColour(tags['roof:colour']);
        if (rc) b.roofColour = rc;
        const wc = parseColour(tags['building:colour']);
        if (wc) b.wallColour = wc;
        if (isPart) b.part = true;
        if (poly.holes.length) b.holes = poly.holes;
        campus.buildings.push(b);
      });
      continue;
    }

    const areaKind = classifyArea(tags);
    if (areaKind && (el.type === 'relation' || tags.highway !== 'pedestrian' || tags.area === 'yes')) {
      for (const [i, poly] of polygonsOf(el).entries()) {
        if (!anyIn(poly.outer) || polygonArea(poly.outer) < 4) continue;
        const a = { id: i ? `${osmId}#${i}` : osmId, kind: areaKind, polygon: poly.outer };
        if (tags.name) a.name = tags.name;
        if (poly.holes.length) a.holes = poly.holes;
        campus.areas.push(a);
      }
      if (areaKind && !tags.highway) continue;
    }

    if (tags.highway && el.type === 'way' && el.geometry && tags.area !== 'yes') {
      const road = classifyRoad(tags);
      if (!road) continue;
      const pts = el.geometry.map(P);
      if (pts.length < 2 || !anyIn(pts)) continue;
      const r = { id: osmId, kind: road.kind, width: road.width, points: pts };
      if (tags.name) r.name = tags.name;
      campus.roads.push(r);
      continue;
    }

    if (tags.waterway && el.type === 'way' && el.geometry && WATERWAY_WIDTH[tags.waterway]) {
      const pts = el.geometry.map(P);
      if (pts.length < 2 || !anyIn(pts)) continue;
      campus.waterways.push({
        id: osmId,
        width: parseLength(tags.width) ?? WATERWAY_WIDTH[tags.waterway],
        points: pts,
      });
    }
  }
  applyBuildingParts(campus);
  return campus;
}

/**
 * Simple 3D Buildings：一栋楼有 building:part 时，外轮廓只是“范围”，真正的体量由各部件决定。
 * 这里把含有部件的外轮廓删掉，部件继承外轮廓的类型和名字（名字只给面积最大的部件，避免标签重复）。
 */
export function applyBuildingParts(campus) {
  const parts = campus.buildings.filter((b) => b.part);
  if (!parts.length) return;
  const drop = new Set();
  for (const outline of campus.buildings) {
    if (outline.part) continue;
    const inside = parts.filter((p) => {
      const [x, z] = centroid(p.footprint);
      return pointInRing(x, z, outline.footprint);
    });
    if (!inside.length) continue;
    drop.add(outline);
    inside.sort((a, b) => polygonArea(b.footprint) - polygonArea(a.footprint));
    for (const p of inside) {
      if (p.kind === 'other') p.kind = outline.kind;
      if (!p.wallColour && outline.wallColour) p.wallColour = outline.wallColour;
    }
    if (outline.name && !inside[0].name) inside[0].name = outline.name;
  }
  campus.buildings = campus.buildings.filter((b) => !drop.has(b));
}
