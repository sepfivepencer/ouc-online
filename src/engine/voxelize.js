// campus.json -> 体素世界。纯函数，可在 Worker 和 Node 测试里运行。
import { World } from './world.js';
import { fillPolygon, strokePolyline, rasterMask } from './raster.js';
import { idx, typeName, nearestColour } from './palette.js';
import { hash3, hashString, mulberry32 } from './rng.js';
import { makeConfig } from './config.js';
import { polygonArea } from '../data/geometry.js';
import { alongPolyline } from '../data/polyline.js';
import { treeShape } from '../data/trees.js';
import { seaDistance } from './coast.js';

// ---------- 方块选择（全部来自共享调色板） ----------

export const GROUND = {
  default: idx('grass', 1),
  grass: idx('grass', 1),
  forest: idx('grass', 4),
  garden: idx('grass', 3),
  pitchA: idx('grass', 5),
  pitchB: idx('grass', 3),
  track: idx('brick', 5),
  trackLine: idx('stone', 3),
  plaza: idx('paving', 3),
  plazaB: idx('paving', 5),
  parking: idx('road', 7),
  sand: idx('wall', 9),
  yard: idx('paving', 2),
  water: idx('water', 1),
};
export const ROAD = {
  major: idx('road', 1),
  minor: idx('road', 3),
  service: idx('road', 5),
  path: idx('paving', 1),
  steps: idx('paving', 7),
  centerLine: idx('stone', 3),
};

/** 不同类型建筑的外墙、勒脚、屋顶 */
export const BUILDING_STYLE = {
  teaching: {
    wall: [idx('wall', 1), idx('wall', 3)],
    trim: idx('stone', 0),
    base: idx('stone', 6),
    roof: idx('roof_tile', 2),
  },
  dormitory: {
    wall: [idx('brick', 1), idx('brick', 3)],
    trim: idx('stone', 2),
    base: idx('brick', 4),
    roof: idx('roof_tile', 4),
  },
  library: {
    wall: [idx('stone', 2), idx('stone', 4)],
    trim: idx('stone', 1),
    base: idx('stone', 8),
    roof: idx('roof_metal', 0),
  },
  sports: {
    wall: [idx('wall', 4), idx('wall', 6)],
    trim: idx('metal', 5),
    base: idx('wall', 12),
    roof: idx('roof_metal', 3),
  },
  canteen: {
    wall: [idx('brick', 7), idx('brick', 9)],
    trim: idx('stone', 0),
    base: idx('stone', 6),
    roof: idx('roof_tile', 0),
  },
  office: {
    wall: [idx('wall', 6), idx('wall', 8)],
    trim: idx('stone', 0),
    base: idx('wall', 12),
    roof: idx('roof_tile', 2),
  },
  residential: {
    wall: [idx('wall', 2), idx('brick', 11)],
    trim: idx('stone', 0),
    base: idx('brick', 4),
    roof: idx('roof_tile', 6),
  },
  other: {
    wall: [idx('wall', 8), idx('wall', 10)],
    trim: idx('stone', 4),
    base: idx('wall', 12),
    roof: idx('roof_tile', 2),
  },
};
const FLAT_ROOF = [idx('wall', 10), idx('paving', 2)];
const WINDOW = idx('glass', 8);
const WINDOW_LIT = idx('window_lit', 2);
const DOOR = idx('wood', 1);
const TRUNK = [idx('trunk', 1), idx('trunk', 3)];
/** 树种 -> 树冠颜色编号。编号决定四季变化，见 tiles.js 的 INDEX_TILES */
export const LEAVES = {
  plain: [idx('foliage', 1), idx('foliage', 3), idx('foliage', 5), idx('foliage', 0)],
  evergreen: [idx('foliage', 4), idx('foliage', 6)],
  ginkgo: [idx('foliage', 9), idx('foliage', 11)],
  blossom: [idx('foliage', 13), idx('foliage', 13)],
};
const SIDEWALK = idx('paving', 4);

// ---------- 主流程 ----------

/**
 * @param {any} campus campus.json
 * @param {{config?:object, skipBuildings?:Set<string>, surroundings?:object, trees?:object|null}} [opts] surroundings 见 scripts/surroundings.py；trees 是 data/trees.js 的 decodeTrees 结果，可以带 mix（树种比例）
 * @returns {{world: World, buildings: Array<object>, bounds: {x0:number,z0:number,x1:number,z1:number}, config: object, trees: Array<object>}}
 */
export function voxelizeCampus(campus, opts = {}) {
  const cfg = makeConfig(opts.config);
  const s = cfg.voxelSize;
  const world = new World(cfg.chunkSize);
  const seed = hashString(campus.id);
  const b = campus.bounds;
  const bounds = {
    x0: Math.floor(b.minX / s),
    z0: Math.floor(b.minZ / s),
    x1: Math.ceil(b.maxX / s) - 1,
    z1: Math.ceil(b.maxZ / s) - 1,
  };

  // 1) 地面：默认草地
  for (let z = bounds.z0; z <= bounds.z1; z++) {
    for (let x = bounds.x0; x <= bounds.x1; x++) world.set(x, 0, z, GROUND.default);
  }
  const inBounds = (x, z) => x >= bounds.x0 && x <= bounds.x1 && z >= bounds.z0 && z <= bounds.z1;
  const setGround = (x, z, v) => {
    if (inBounds(x, z)) world.set(x, 0, z, v);
  };

  // 2) 面状要素，按优先级从低到高覆盖
  const ORDER = ['grass', 'forest', 'garden', 'yard', 'parking', 'plaza', 'pitch', 'track', 'sand', 'water'];
  const areas = campus.areas.slice().sort((a, c) => ORDER.indexOf(a.kind) - ORDER.indexOf(c.kind));
  for (const a of areas) {
    const rings = [a.polygon, ...(a.holes || [])];
    if (a.kind === 'track') paintTrack(rings, s, setGround);
    else fillPolygon(rings, s, (x, z) => setGround(x, z, groundFor(a.kind, x, z)));
  }

  // 3) 水道和道路（路比草地、广场优先，但不压水面）
  for (const w of campus.waterways) strokePolyline(w.points, w.width, s, (x, z) => setGround(x, z, GROUND.water));
  const roadOrder = { path: 0, steps: 0, service: 1, minor: 2, major: 3 };
  const roads = campus.roads.slice().sort((a, c) => roadOrder[a.kind] - roadOrder[c.kind]);
  // 车行道两侧先铺人行道（只铺在草地上）
  for (const r of roads) {
    if (r.kind !== 'major' && r.kind !== 'minor') continue;
    strokePolyline(r.points, r.width + 3.4, s, (x, z) => {
      if (inBounds(x, z) && typeName(world.get(x, 0, z)) === 'grass') world.set(x, 0, z, SIDEWALK);
    });
  }
  for (const r of roads) {
    strokePolyline(r.points, r.width, s, (x, z) => {
      if (!inBounds(x, z) || (!cfg.bridges && world.get(x, 0, z) === GROUND.water)) return;
      world.set(x, 0, z, ROAD[r.kind]);
    });
  }

  // 主路中间的虚线
  for (const r of roads) {
    if (r.kind !== 'major') continue;
    for (const p of alongPolyline(r.points, s)) {
      if (p.at % 7 >= 3) continue;
      const x = Math.floor(p.x / s),
        z = Math.floor(p.z / s);
      if (inBounds(x, z) && world.get(x, 0, z) === ROAD.major) world.set(x, 0, z, ROAD.centerLine);
    }
  }
  // 海边：沙滩和海
  const scene = opts.surroundings?.scene ?? {};
  const coast = opts.surroundings?.coast;
  if (coast) {
    for (let z = bounds.z0; z <= bounds.z1; z++) {
      for (let x = bounds.x1; x >= bounds.x0; x--) {
        const d = seaDistance(coast, (x + 0.5) * s, (z + 0.5) * s); // 正数 = 离海多远
        if (d > coast.beach) {
          if (coast.sea === 'east') break;
          else continue;
        }
        if (d < 0) world.set(x, 0, z, 0);
        else if (typeName(world.get(x, 0, z)) === 'grass') world.set(x, 0, z, GROUND.sand);
      }
    }
  }

  // 4) 建筑
  const placed = [];
  for (const bd of campus.buildings) {
    if (opts.skipBuildings?.has(bd.id)) continue;
    const info = voxelizeBuilding(world, bd, cfg, seed);
    if (info) placed.push(info);
  }

  // 5) 树
  const rng = mulberry32(seed ^ 0x7ee5);
  const trees = [];
  const streetSpecies = (r) =>
    pickSpecies(scene.street, hash3(Math.round(r.points[0][0]), 7, Math.round(r.points[0][1]), seed));
  const canPlant = (x, z) => inBounds(x, z) && typeName(world.get(x, 0, z)) === 'grass' && !world.get(x, 1, z);
  if (opts.trees) plantReal();
  else plantGuess();

  return { world, buildings: placed, bounds, config: cfg, trees };

  /** 真实的树：位置、高度、冠幅来自 trees.json；树种按片区定，路边的跟着那条路 */
  function plantReal() {
    const { count, x: X, z: Z, height, crown, mix } = opts.trees;
    const groves = campus.areas
      .filter((a) => scene.groves?.[a.name])
      .map((a) => ({ species: scene.groves[a.name], mask: rasterMask([a.polygon, ...(a.holes || [])], s) }));
    const along = new Map(),
      K = 5;
    for (const r of roads) {
      if (r.kind === 'steps' || r.kind === 'service') continue;
      const species = streetSpecies(r),
        side = r.width / 2 + 2.5;
      for (const p of alongPolyline(r.points, K / 2))
        for (const k of [-1, 0, 1])
          along.set(`${Math.floor((p.x + p.nx * side * k) / K)},${Math.floor((p.z + p.nz * side * k) / K)}`, species);
    }
    const free = (x, z) => canPlant(x, z) && !world.get(x, 2, z);
    for (let i = 0; i < count; i++) {
      const tx = X[i] / s,
        tz = Z[i] / s;
      if (!inBounds(Math.floor(tx), Math.floor(tz))) continue;
      // 树冠伸到路面、屋顶上空的，树干挪到旁边最近的草地上
      let spot = null;
      for (let r = 0; r <= 3 && !spot; r++)
        for (let k = 0; k < (r ? 8 : 1) && !spot; k++) {
          const x = Math.floor(tx + Math.cos(k * 0.785) * r),
            z = Math.floor(tz + Math.sin(k * 0.785) * r);
          if (free(x, z)) spot = [x, z];
        }
      if (!spot) continue;
      const [x, z] = spot,
        h = height[i] / s;
      let species =
        groves.find(({ mask: m }) => m.mask[(z - m.z0) * m.w + x - m.x0] && x >= m.x0 && x < m.x0 + m.w)?.species ??
        along.get(`${Math.floor((x * s) / K)},${Math.floor((z * s) / K)}`);
      species ??=
        rng() < 0.65
          ? pickSpecies(mix, hash3(Math.floor(x / 34), 5, Math.floor(z / 34), seed))
          : pickSpecies(mix, rng());
      if (species === 'blossom' && height[i] > 11) species = 'plain'; // 海棠、玉兰、樱花长不了这么高
      // 挨着房子的一侧收窄，不让树冠插进墙里
      let c = crown[i] / s;
      for (let k = 0; k < 8; k++)
        for (let d = 1; d < c; d++) {
          const t = typeName(
            world.get(Math.floor(x + 0.5 + Math.cos(k * 0.785) * d), 4, Math.floor(z + 0.5 + Math.sin(k * 0.785) * d)),
          );
          if (t && t !== 'air' && t !== 'foliage' && t !== 'trunk') {
            c = d;
            break;
          }
        }
      trees.push(placeTree(world, x, z, rng, s, species, { height: h, crown: Math.max(1.2, c) }));
    }
  }

  /** 没有真实数据时：OSM 里的树 + 林地、花园、路边和空地上程序生成的树 */
  function plantGuess() {
    for (const [tx, tz] of campus.trees) {
      const x = Math.floor(tx / s),
        z = Math.floor(tz / s);
      if (canPlant(x, z)) trees.push(placeTree(world, x, z, rng, s));
    }
    for (const a of campus.areas) {
      const density = cfg.treeDensity[a.kind];
      if (!density) continue;
      const area = polygonArea(a.polygon);
      const n = Math.min(4000, Math.floor(area * density));
      const mask = rasterMask([a.polygon, ...(a.holes || [])], s);
      if (!mask.count) continue;
      const species = scene.groves?.[a.name];
      for (let i = 0; i < n; i++) {
        const mx = Math.floor(rng() * mask.w),
          mz = Math.floor(rng() * mask.h);
        if (!mask.mask[mz * mask.w + mx]) continue;
        const x = mask.x0 + mx,
          z = mask.z0 + mz;
        if (canPlant(x, z) && clearAround(world, x, z, 2)) trees.push(placeTree(world, x, z, rng, s, species));
      }
    }
    // 行道树：每条路一个树种
    for (const r of roads) {
      if (r.kind === 'steps' || r.kind === 'service') continue;
      const species = streetSpecies(r);
      const side = r.width / 2 + (r.kind === 'path' ? 1.6 : 3.2);
      const gap = cfg.streetTreeGap * (r.kind === 'path' ? 1.6 : 1);
      for (const p of alongPolyline(r.points, gap, gap / 2)) {
        for (const k of [-1, 1]) {
          const x = Math.floor((p.x + p.nx * side * k) / s),
            z = Math.floor((p.z + p.nz * side * k) / s);
          if (canPlant(x, z) && clearAround(world, x, z, 2)) trees.push(placeTree(world, x, z, rng, s, species));
        }
      }
    }
    // 其余空地上零散几棵，三五成群
    const scatter = Math.min(
      5000,
      Math.floor(((bounds.x1 - bounds.x0) * (bounds.z1 - bounds.z0) * s * s * cfg.scatterDensity) / 3),
    );
    for (let i = 0; i < scatter; i++) {
      const x0 = bounds.x0 + Math.floor(rng() * (bounds.x1 - bounds.x0)),
        z0 = bounds.z0 + Math.floor(rng() * (bounds.z1 - bounds.z0));
      for (let k = 0; k < 3; k++) {
        const x = x0 + Math.floor(rng() * 12) - 6,
          z = z0 + Math.floor(rng() * 12) - 6;
        if (canPlant(x, z) && world.get(x, 0, z) === GROUND.default && clearAround(world, x, z, 3))
          trees.push(placeTree(world, x, z, rng, s));
      }
    }
  }
}

function groundFor(kind, x, z) {
  switch (kind) {
    case 'pitch':
      return Math.floor(x / 4) & 1 ? GROUND.pitchA : GROUND.pitchB; // 草坪条纹
    case 'plaza':
      return ((x + z) & 3) === 0 ? GROUND.plazaB : GROUND.plaza;
    default:
      return GROUND[kind] ?? GROUND.default;
  }
}

/** 跑道：红色塑胶 + 每隔几格一条白线（沿最近的边） */
function paintTrack(rings, s, setGround) {
  const m = rasterMask(rings, s);
  const dist = distanceTransform(m.mask, m.w, m.h);
  for (let j = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++) {
      const k = j * m.w + i;
      if (!m.mask[k]) continue;
      const d = dist[k];
      // 外圈 8 格是跑道，再往里是草坪（足球场）
      const v = d > 9 ? GROUND.pitchB : d % 2 === 0 && d > 1 && d < 9 ? GROUND.trackLine : GROUND.track;
      setGround(m.x0 + i, m.z0 + j, v);
    }
  }
}

/** 4 邻域距离变换：每个格子到多边形外面的格数（边上 = 1） */
export function distanceTransform(mask, w, h) {
  const d = new Int32Array(w * h);
  const INF = 1 << 29;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!d[k]) continue;
      const up = j > 0 ? d[k - w] : 0,
        left = i > 0 ? d[k - 1] : 0;
      d[k] = Math.min(d[k], up + 1, left + 1);
    }
  for (let j = h - 1; j >= 0; j--)
    for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      if (!d[k]) continue;
      const dn = j < h - 1 ? d[k + w] : 0,
        right = i < w - 1 ? d[k + 1] : 0;
      d[k] = Math.min(d[k], dn + 1, right + 1);
    }
  return d;
}

function clearAround(world, x, z, r) {
  for (let dz = -r; dz <= r; dz++)
    for (let dx = -r; dx <= r; dx++) {
      if (world.get(x + dx, 1, z + dz) || world.get(x + dx, 2, z + dz)) return false;
    }
  return true;
}

// ---------- 建筑 ----------

/** 默认屋顶：低矮小楼用坡顶，其余平顶 */
export function chooseRoof(bd, area) {
  if (bd.roofShape) return bd.roofShape;
  if (bd.levels <= 2 && area < 400 && (bd.kind === 'residential' || bd.kind === 'other')) return 'hipped';
  return 'flat';
}

/**
 * 栅格化一栋建筑。返回放置信息（占地格子数、包围盒、高度），清场和开发者模式会用到。
 */
export function voxelizeBuilding(world, bd, cfg, seed = 0) {
  const s = cfg.voxelSize;
  const rings = [bd.footprint, ...(bd.holes || [])];
  const m = rasterMask(rings, s);
  if (!m.count) return null;
  const { w, h, mask, x0, z0 } = m;
  const at = (i, j) => (i >= 0 && j >= 0 && i < w && j < h ? mask[j * w + i] : 0);

  const heightBlocks = Math.max(2, Math.round(bd.height / s));
  const storey = Math.max(cfg.storeyMin, Math.min(cfg.storeyMax, Math.round(heightBlocks / bd.levels)));
  const wallH = Math.max(storey, bd.levels * storey);
  const baseY = 1 + Math.round((bd.minHeight || 0) / s);
  const top = baseY + wallH - 1;
  const baseStyle = BUILDING_STYLE[bd.kind] || BUILDING_STYLE.other;
  // OSM 里写了 roof:colour / building:colour 就用调色板里最接近的颜色
  const style = {
    ...baseStyle,
    roof: bd.roofColour
      ? nearestColour(bd.roofColour, ['roof_tile', 'roof_metal', 'brick', 'stone', 'wood', 'metal', 'decor'])
      : baseStyle.roof,
    wall: bd.wallColour
      ? [0, 1].map(() => nearestColour(bd.wallColour, ['wall', 'brick', 'stone', 'paving', 'wood', 'decor']))
      : baseStyle.wall,
    roofColourSet: Boolean(bd.roofColour),
  };
  const bseed = hashString(bd.id) ^ seed;
  const wall = style.wall[bseed & 1];
  const litRatio = 0.25 + ((bseed >>> 3) % 40) / 100;
  const area = polygonArea(bd.footprint);
  const roof = chooseRoof(bd, area);
  const dist = distanceTransform(mask, w, h);
  const ridgeAlongX = ridgeAxis(bd, w, h);
  const roofRise = bd.roofHeight ? Math.max(1, Math.round(bd.roofHeight / s)) : null;

  // 门：最南面（z 最大）那排外墙的中点；大楼在北面再开一个
  const doors = new Set();
  let southJ = -1;
  for (let j = h - 1; j >= 0 && southJ < 0; j--)
    for (let i = 0; i < w; i++)
      if (mask[j * w + i] && !at(i, j + 1)) {
        southJ = j;
        break;
      }
  if (southJ >= 0) {
    const row = [];
    for (let i = 0; i < w; i++) if (mask[southJ * w + i] && !at(i, southJ + 1)) row.push(i);
    const mid = row[Math.floor(row.length / 2)];
    doors.add(southJ * w + mid);
    if (row.length >= 6) doors.add(southJ * w + row[Math.floor(row.length / 2) - 1]);
  }

  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!mask[k]) continue;
      const x = x0 + i,
        z = z0 + j;
      const outX = !at(i - 1, j) || !at(i + 1, j);
      const outZ = !at(i, j - 1) || !at(i, j + 1);
      const edge = outX || outZ;
      const corner = outX && outZ;
      const along = outX ? z : x; // 立面方向上的坐标
      // 底层到墙顶
      for (let y = baseY; y <= top; y++) {
        let v = wall;
        if (edge) {
          const ly = (y - baseY) % storey;
          const level = Math.floor((y - baseY) / storey);
          const windowRow = storey <= 3 ? ly === 1 : ly === 1 || ly === 2;
          const windowCol = !corner && ((along % 3) + 3) % 3 !== 0;
          if (y === baseY && baseY === 1) v = style.base;
          else if (ly === 0 && level > 0) v = style.trim;
          else if (windowRow && windowCol) v = hash3(x, y, z, bseed) < litRatio ? WINDOW_LIT : WINDOW;
          if (doors.has(k) && baseY === 1 && y - baseY < storey - 1) v = DOOR;
        }
        world.set(x, y, z, v);
      }
      // 屋顶
      buildRoof(world, {
        roof,
        x,
        z,
        i,
        j,
        k,
        top,
        edge,
        outX,
        dist,
        w,
        h,
        mask,
        style,
        cfg,
        wall,
        bd,
        ridgeAlongX,
        roofRise,
      });
    }
  }

  if (roof === 'onion') buildOnion(world, { x0, z0, w, h, top, style, roofRise, s });

  // 大平顶上加一个小机房
  if (roof === 'flat' && m.count > 600) {
    const ci = Math.floor(w / 2),
      cj = Math.floor(h / 2);
    if (dist[cj * w + ci] > 4) {
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -2; di <= 2; di++)
          for (let y = top + 1; y <= top + 2; y++) {
            world.set(x0 + ci + di, y, z0 + cj + dj, y === top + 2 ? FLAT_ROOF[1] : style.wall[1]);
          }
    }
  }

  return {
    id: bd.id,
    name: bd.name,
    kind: bd.kind,
    cells: m.count,
    storey,
    box: { x0, z0, x1: x0 + w - 1, z1: z0 + h - 1 },
    top,
    roof,
  };
}

/**
 * 屋脊沿哪个轴：默认沿长边；roof:direction 是坡面朝向，屋脊和它垂直；roof:orientation=across 反过来。
 * 本地坐标 x 向东、z 向南。
 */
export function ridgeAxis(bd, w, h) {
  let alongX = w >= h;
  if (bd.roofDirection != null) {
    const d = bd.roofDirection % 180;
    alongX = d < 45 || d >= 135; // 坡朝南北 -> 屋脊东西向
  } else if (bd.roofAcross) {
    alongX = !alongX;
  }
  return alongX;
}

function buildRoof(world, p) {
  const { roof, x, z, i, j, k, top, edge, dist, w, h, mask, style, cfg, wall, ridgeAlongX, roofRise } = p;
  if (roof === 'flat') {
    world.set(x, top, z, edge ? style.trim : FLAT_ROOF[0]);
    if (edge) world.set(x, top + 1, z, style.trim); // 女儿墙
    return;
  }
  if (roof === 'onion') return; // 单独做（会鼓出墙面）
  const span = ridgeAlongX ? h : w; // 垂直屋脊方向的宽度
  const half = span / 2;
  const across = ridgeAlongX ? Math.min(j, h - 1 - j) : Math.min(i, w - 1 - i); // 到檐口的距离
  const cap = roofRise ?? cfg.maxRoofRise;
  // 写了 roof:height 就按它定坡度，否则保持 45°
  const slope = roofRise ? roofRise / Math.max(1, half - 0.5) : 1;
  let rise;
  switch (roof) {
    case 'dome': {
      const r = Math.min(w, h) / 2;
      const dx = i + 0.5 - w / 2,
        dz = j + 0.5 - h / 2;
      const hh = Math.sqrt(Math.max(0, r * r - dx * dx - dz * dz));
      rise = Math.floor(roofRise ? (hh / r) * roofRise : hh);
      for (let y = top + 1; y <= top + rise; y++)
        world.set(x, y, z, style.roofColourSet ? style.roof : idx('roof_metal', 1));
      return;
    }
    case 'round': {
      // 筒拱：沿屋脊方向的半圆柱
      const t = (across + 0.5) / half; // 0 檐口 -> 1 屋脊
      const hh = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
      rise = Math.round(hh * (roofRise ?? Math.min(half, cfg.maxRoofRise + 2)));
      break;
    }
    case 'cone': {
      const r = Math.min(w, h) / 2;
      const d = Math.hypot(i + 0.5 - w / 2, j + 0.5 - h / 2);
      rise = Math.round(Math.max(0, r - d) * (roofRise ? roofRise / r : 1.2));
      break;
    }
    case 'gabled':
      rise = Math.floor(across * slope);
      break;
    case 'half_hipped': {
      // 双坡，两端山尖切成小四坡
      const gable = Math.floor(across * slope);
      const hip = Math.floor((dist[k] - 1) * slope) + Math.ceil(Math.min(cap, half * slope) * 0.6);
      rise = Math.min(gable, hip);
      break;
    }
    case 'gambrel': // 复折式：下段陡、上段缓
    case 'mansard': {
      const d = roof === 'gambrel' ? across : dist[k] - 1;
      const knee = Math.max(1, Math.floor(half * 0.35));
      rise = d <= knee ? d * 2 : knee * 2 + Math.floor((d - knee) * 0.5);
      break;
    }
    case 'skillion': {
      // 单坡：高边在坡面朝向的反方向
      const dir = p.bd.roofDirection;
      const pos = ridgeAlongX
        ? (dir != null && dir % 360 < 90) || dir >= 270
          ? h - 1 - j
          : j
        : dir != null && dir < 180
          ? w - 1 - i
          : i;
      rise = Math.floor((pos / Math.max(1, span - 1)) * (roofRise ?? 3));
      break;
    }
    default: // hipped / pyramidal：距离变换天然就是四坡
      rise = Math.floor((dist[k] - 1) * slope);
  }
  rise = Math.max(0, Math.min(rise, roof === 'gabled' || roof === 'round' ? Math.max(cap, roofRise ?? 0) : cap));
  const gableEnd =
    (roof === 'gabled' || roof === 'round' || roof === 'gambrel') &&
    (ridgeAlongX
      ? i === 0 || !mask[k - 1] || i === w - 1 || !mask[k + 1]
      : j === 0 || !mask[k - w] || j === h - 1 || !mask[k + w]);
  for (let y = top + 1; y <= top + 1 + rise; y++) {
    world.set(x, y, z, gableEnd && y < top + 1 + rise ? wall : style.roof);
  }
}

/** 洋葱顶：先鼓出再收尖，顶上一根尖 */
function buildOnion(world, { x0, z0, w, h, top, style, roofRise }) {
  const R = Math.min(w, h) / 2;
  const H = roofRise ?? Math.round(R * 2.2);
  const cx = x0 + w / 2,
    cz = z0 + h / 2;
  for (let n = 0; n <= H; n++) {
    const t = n / H;
    const r = R * (t < 0.35 ? 0.85 + t * 0.6 : 1.06 * Math.cos((((t - 0.35) / 0.65) * Math.PI) / 2) ** 1.4);
    for (let z = Math.floor(cz - r - 1); z <= cz + r + 1; z++)
      for (let x = Math.floor(x0 - 1); x <= x0 + w; x++) {
        if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) <= r) world.set(x, top + 1 + n, z, style.roof);
      }
  }
  for (let y = top + H + 2; y <= top + H + 4; y++) world.set(Math.floor(cx), y, Math.floor(cz), idx('metal', 5));
}

// ---------- 树 ----------

/** 按权重选树种；r 是 0-1 的随机数。没有配置时以普通落叶树为主 */
export function pickSpecies(weights, r) {
  const list = Object.entries(weights ?? { plain: 0.7, evergreen: 0.15, blossom: 0.15 });
  let t = r * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [name, w] of list) {
    t -= w;
    if (t <= 0) return name;
  }
  return list[0][0];
}

/**
 * @param {string} [species] plain / evergreen / ginkgo / blossom；省略时随机（两成是针叶树）
 * @param {{height:number, crown:number}} [size] 真实的树高和冠幅（方块）；省略时随机
 * @returns {{x:number, z:number, h:number, r:number, kind:string, seed:number}} 树的位置和大小（细腻画风按它摆平滑的树）
 */
export function placeTree(world, x, z, rng, s = 1, species, size) {
  const conifer = species ? species === 'evergreen' : rng() < 0.2;
  const wide = size
    ? Math.max(2, Math.min(4, Math.round(size.crown * 0.85)))
    : conifer
      ? 2
      : 2 + (rng() < 0.35 ? 1 : 0);
  const layers = conifer
    ? size
      ? Math.max(4, Math.min(12, Math.round(size.height * 0.62)))
      : 4 + Math.floor(rng() * 2)
    : 0;
  const trunkH = size
    ? Math.max(2, Math.round(size.height - (conifer ? layers - 1 : wide * 2 - 1)))
    : Math.max(2, Math.round((3 + Math.floor(rng() * 3)) / s));
  const trunk = TRUNK[rng() < 0.5 ? 0 : 1];
  const palette = LEAVES[conifer ? 'evergreen' : (species ?? (rng() < 0.12 ? 'blossom' : 'plain'))];
  const leaf = palette[Math.floor(rng() * palette.length)];
  const kind = conifer ? 'evergreen' : Object.keys(LEAVES).find((k) => LEAVES[k] === palette);
  const info = {
    x: x + 0.5,
    z: z + 0.5,
    h: trunkH,
    r: wide,
    ...(size && treeShape(size.height, size.crown, conifer)),
    kind,
    seed: (hash3(x, 3, z) * 9973) | 0,
  };
  for (let y = 1; y <= trunkH; y++) world.set(x, y, z, trunk);
  if (conifer) {
    for (let l = 0; l < layers; l++) {
      const r = Math.min(wide + 1, Math.max(0, Math.floor((layers - l) / 2)));
      const y = trunkH - 1 + l;
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dz) <= r + (l % 2 ? 0 : 1) && !world.get(x + dx, y, z + dz))
            world.set(x + dx, y, z + dz, leaf);
        }
    }
    world.set(x, trunkH - 1 + layers, z, leaf);
    return info;
  }
  const r = wide;
  const cy = trunkH + r - 1;
  for (let dy = -r; dy <= r; dy++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const d = (dx * dx + dz * dz) / (r * r) + (dy * dy) / ((r - 0.5) * (r - 0.5));
        if (d > 1.05) continue;
        if (d > 0.7 && rng() < 0.3) continue; // 边缘随机缺口
        if (!world.get(x + dx, cy + dy, z + dz)) world.set(x + dx, cy + dy, z + dz, leaf);
      }
  return info;
}
