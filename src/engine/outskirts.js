// 校园边界以外：真实高程的方块地形、沙滩、海面、校外街区、公交站、远处的树，还有渔船和浮标。没有外围数据的学校是一片平地。
import * as THREE from 'three';
import { boxGeometry, modelBoxes, paletteRgb } from './boxModel.js';
import models from '../../data/assets/models.json';
import { TILE_ID } from './tiles.js';
import { idx } from './palette.js';
import { hash3 } from './rng.js';
import { hexRgb } from '../smooth/builder.js';
import { seaDistance } from './coast.js';
import { createTerrain, CELL, HALF, N } from './terrain.js';
import { treeShape } from '../data/trees.js';
import { smoothGeometry } from '../smooth/geometry.js';
import { createBusStops } from './busStops.js';

// 海滩剖面：[离岸距离, 高度]。潮位 1:1 换算成水面高度，退潮时露出三四十米湿沙滩
const BEACH = [
  [-4, 0.35],
  [9, -0.85],
  [70, -7],
];
const MEAN_SEA = -1.7;
/** 潮位（米，相对平均海平面）-> 水面高度；大潮也不淹过干沙滩 */
export const seaLevel = (tide) => Math.min(0.3, MEAN_SEA + tide);
/** 水面高 y 时，水边线在海岸线外多少米 */
export function waterline(y) {
  for (let i = 1; i < BEACH.length; i++) {
    const [d0, y0] = BEACH[i - 1],
      [d1, y1] = BEACH[i];
    if (y >= y1) return d0 + ((y0 - y) / (y0 - y1)) * (d1 - d0);
  }
  return BEACH[BEACH.length - 1][0];
}

/** 离岸 d 米处沙滩的高度 */
function beachY(d) {
  if (d <= BEACH[0][0]) return Math.min(0.7, BEACH[0][1] + (BEACH[0][0] - d) * 0.012);
  for (let i = 1; i < BEACH.length; i++) {
    const [d0, y0] = BEACH[i - 1],
      [d1, y1] = BEACH[i];
    if (d <= d1) return y0 + ((d - d0) / (d1 - d0)) * (y1 - y0);
  }
  return BEACH[BEACH.length - 1][1];
}

/** 地形没有需要磨圆的棱：把边距属性填成很远 */
function farEdges(g, n) {
  for (const k of ['bev', 'occ']) g.setAttribute(k, new THREE.BufferAttribute(new Uint16Array(n * 4).fill(25600), 4));
  g.setAttribute('uvm', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
}

/** 房子和马路占了哪些 4 米格子：树不种在上面 */
function occupancy(district) {
  const taken = new Set(),
    K = 4;
  const mark = (x0, z0, x1, z1) => {
    for (let j = Math.floor(z0 / K); j <= Math.floor(z1 / K); j++)
      for (let i = Math.floor(x0 / K); i <= Math.floor(x1 / K); i++) taken.add(i * 100003 + j);
  };
  for (const b of district?.buildings ?? []) {
    const xs = b.footprint.map((p) => p[0]),
      zs = b.footprint.map((p) => p[1]);
    mark(Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2);
  }
  for (const r of district?.roads ?? [])
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1],
        [bx, bz] = r.points[i],
        n = Math.ceil(Math.hypot(bx - ax, bz - az) / K),
        h = r.width / 2 + 1;
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n,
          z = az + ((bz - az) * k) / n;
        mark(x - h, z - h, x + h, z + h);
      }
    }
  return (x, z) => taken.has(Math.floor(x / K) * 100003 + Math.floor(z / K));
}

/**
 * @param {{surroundings?:object|null, bounds:object, voxelSize:number, smooth?:boolean, district?:object|null, districtMeshes?:object|null, roads?:object[], groundMaterial?:THREE.Material}} p
 *   district：expandDistrict 的结果；trees：decodeTrees 的结果；districtMeshes：Worker 算好的网格；roads：校园里外全部道路，公交站靠它找路边
 */
export function createOutskirts(
  parent,
  material,
  shared,
  {
    surroundings,
    bounds,
    voxelSize: s,
    smooth = false,
    district = null,
    trees: realTrees = null,
    districtMeshes = null,
    roads = [],
    groundMaterial = material,
  },
) {
  const group = new THREE.Group();
  group.name = 'outskirts';
  group.scale.setScalar(1 / s);
  parent.add(group);
  const disposables = [];
  const { FLAT_Y, coast, B, outside, landHeight, H, groundY } = createTerrain({
    surroundings,
    bounds,
    voxelSize: s,
    smooth,
  });

  // ---- 地形：每格一个方柱，只画顶面和高出邻居的侧面 ----
  const pos = [],
    nrm = [],
    col = [],
    tile = [],
    index = [];
  const quad = (a, b, c, d, n, rgb, t) => {
    const k = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) {
      nrm.push(...n);
      col.push(...rgb);
      tile.push(t);
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const GRASS = smooth ? hexRgb('#69a548') : paletteRgb(idx('grass', 1)),
    WOODS = paletteRgb(idx('foliage', 0)),
    ROCK = paletteRgb(idx('stone', 15));
  if (smooth) {
    // 细腻画风：连续起伏的地面，颜色随高度和坡度渐变
    const HILL = hexRgb('#4f8a45'),
      STONE = hexRgb('#8f8c80');
    const V = (i, j) => {
      const x = -HALF + i * CELL,
        z = -HALF + j * CELL,
        y = landHeight(x, z);
      const n = new THREE.Vector3(
        landHeight(x - 24, z) - landHeight(x + 24, z),
        48,
        landHeight(x, z - 24) - landHeight(x, z + 24),
      ).normalize();
      const up = THREE.MathUtils.smoothstep(y, 6, 45),
        rock = THREE.MathUtils.smoothstep(y, 170, 260) * THREE.MathUtils.smoothstep(1 - n.y, 0.05, 0.2);
      const f = 0.92 + hash3(i, 1, j) * 0.14;
      return {
        p: [x, y, z],
        n: n.toArray(),
        c: GRASS.map((g, k) => ((g + (HILL[k] - g) * up) * (1 - rock) + STONE[k] * rock) * f),
      };
    };
    const id = new Map();
    const vert = (i, j) => {
      const k = j * (N + 1) + i;
      if (!id.has(k)) {
        const v = V(i, j);
        id.set(k, pos.length / 3);
        pos.push(...v.p);
        nrm.push(...v.n);
        col.push(...v.c);
        tile.push(TILE_ID.grass_top);
      }
      return id.get(k);
    };
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (H[j * N + i] < 0) continue;
        const x0 = -HALF + i * CELL,
          z0 = -HALF + j * CELL;
        if (x0 >= B.x0 && x0 + CELL <= B.x1 && z0 >= B.z0 && z0 + CELL <= B.z1) continue;
        if (x0 + CELL > B.x0 && x0 < B.x1 && z0 + CELL > B.z0 && z0 < B.z1) {
          // 压着校园边线：只画外面的部分
          const X = [x0, ...[B.x0, B.x1].filter((v) => v > x0 && v < x0 + CELL), x0 + CELL],
            Z = [z0, ...[B.z0, B.z1].filter((v) => v > z0 && v < z0 + CELL), z0 + CELL];
          for (let q = 0; q < Z.length - 1; q++)
            for (let p = 0; p < X.length - 1; p++) {
              if (outside((X[p] + X[p + 1]) / 2, (Z[q] + Z[q + 1]) / 2) > 0)
                quad(
                  [X[p], FLAT_Y, Z[q + 1]],
                  [X[p + 1], FLAT_Y, Z[q + 1]],
                  [X[p + 1], FLAT_Y, Z[q]],
                  [X[p], FLAT_Y, Z[q]],
                  [0, 1, 0],
                  GRASS,
                  TILE_ID.grass_top,
                );
            }
          continue;
        }
        const a = vert(i, j + 1),
          b = vert(i + 1, j + 1),
          c = vert(i + 1, j),
          d = vert(i, j);
        index.push(a, b, c, a, c, d);
      }
  } else
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const y = H[j * N + i];
        if (y < 0) continue;
        const x0 = -HALF + i * CELL,
          z0 = -HALF + j * CELL,
          x1 = x0 + CELL,
          z1 = z0 + CELL;
        if (x0 >= B.x0 && x1 <= B.x1 && z0 >= B.z0 && z1 <= B.z1) continue; // 校园里面不画
        const r = hash3(i, 3, j);
        const base = y > 200 && r < 0.35 ? ROCK : y > 12 || r < 0.12 ? WOODS : GRASS;
        const f = 0.82 + hash3(i, 1, j) * 0.3;
        const rgb = base.map((v) => v * f);
        const t = base === ROCK ? TILE_ID.stone : base === WOODS ? TILE_ID.leaves_evergreen : TILE_ID.grass_top;
        quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], rgb, t);
        const side = rgb.map((v) => v * 0.8);
        const nb = (a, b) => (a < 0 || b < 0 || a >= N || b >= N ? -9 : Math.max(-3, H[b * N + a]));
        let h = nb(i + 1, j);
        if (h < y) quad([x1, h, z1], [x1, h, z0], [x1, y, z0], [x1, y, z1], [1, 0, 0], side, t);
        h = nb(i - 1, j);
        if (h < y) quad([x0, h, z0], [x0, h, z1], [x0, y, z1], [x0, y, z0], [-1, 0, 0], side, t);
        h = nb(i, j + 1);
        if (h < y) quad([x0, h, z1], [x1, h, z1], [x1, y, z1], [x0, y, z1], [0, 0, 1], side, t);
        h = nb(i, j - 1);
        if (h < y) quad([x1, h, z0], [x0, h, z0], [x0, y, z0], [x1, y, z0], [0, 0, -1], side, t);
      }

  // ---- 沙滩：沿海岸线的一条带子，从草地斜着伸进海里 ----
  if (coast) {
    const dir = coast.sea === 'west' ? -1 : 1;
    const profile = [
      [-74, 0.62, GRASS, 'grass_top'],
      [-coast.beach, 0.7, GRASS, 'grass_top'],
      [-coast.beach, 0.7, null, 'sand'],
      ...BEACH.map(([d, y]) => [d, y, null, 'sand']),
    ];
    const SAND = smooth ? hexRgb('#ecd9a8') : paletteRgb(idx('wall', 9)),
      WETSAND = SAND.map((v) => v * 0.62);
    const L = coast.line;
    // 折点处用相邻两段法线的平均，带子不会断开
    const nr = L.map((_, i) => {
      let nx = 0,
        nz = 0;
      for (const [a, b] of [
        [i - 1, i],
        [i, i + 1],
      ]) {
        if (!L[a] || !L[b]) continue;
        const l = Math.hypot(L[b][0] - L[a][0], L[b][1] - L[a][1]);
        nx += ((L[b][1] - L[a][1]) / l) * dir;
        nz -= ((L[b][0] - L[a][0]) / l) * dir;
      }
      const l = Math.hypot(nx, nz);
      return [nx / l, nz / l];
    });
    for (let i = 0; i < L.length - 1; i++)
      for (let k = 0; k < profile.length - 1; k++) {
        if (k === 1) continue;
        const P = (q, w) => [L[q][0] + nr[q][0] * profile[w][0], profile[w][1], L[q][1] + nr[q][1] * profile[w][0]];
        const rgb = profile[k][2] ?? (k >= 3 ? WETSAND : SAND);
        const t = TILE_ID[profile[k][3]];
        if (dir > 0) quad(P(i, k), P(i + 1, k), P(i + 1, k + 1), P(i, k + 1), [0, 1, 0], rgb, t);
        else quad(P(i, k), P(i, k + 1), P(i + 1, k + 1), P(i + 1, k), [0, 1, 0], rgb, t);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('tile', new THREE.Float32BufferAttribute(tile, 1));
  g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(tile.length), 1));
  if (smooth) farEdges(g, tile.length);
  g.setIndex(index);
  const land = new THREE.Mesh(g, material);
  land.receiveShadow = true;
  group.add(land);
  disposables.push(g);

  // ---- 校外街区 ----
  for (const a of [...(districtMeshes?.buildings ?? []), districtMeshes?.ground]) {
    if (!a) continue;
    const ground = a === districtMeshes.ground,
      mesh = new THREE.Mesh(smoothGeometry(a), ground ? groundMaterial : material);
    mesh.castShadow = !ground;
    mesh.receiveShadow = true;
    if (ground) mesh.renderOrder = 1;
    group.add(mesh);
    disposables.push(mesh.geometry);
  }
  const stops = createBusStops(group, material, district?.stops ?? [], roads, (x, z) =>
    outside(x, z) > 0 ? groundY(x, z) : 1,
  );
  disposables.push(stops);

  // ---- 外围的树：近处 700 米内。有真实数据的范围里用真实的，再往外程序生成 ----
  const taken = occupancy(district);
  const treeGeo = boxGeometry([
    { at: [0, 0, 0], size: [0.8, 4, 0.8], c: idx('trunk', 1), tile: 'bark' },
    { at: [0, 3, 0], size: [5, 3, 5], c: idx('foliage', 1), tile: 'leaves' },
    { at: [0, 6, 0], size: [3.4, 2, 3.4], c: idx('foliage', 3), tile: 'leaves' },
  ]);
  const spots = []; // [x, y, z, 大小, 真实的 {h, r}]
  let known = 0; // 真实数据盖到校园外多少米
  for (let i = 0; i < (realTrees?.count ?? 0); i++) {
    const x = realTrees.x[i],
      z = realTrees.z[i],
      d = outside(x, z);
    if (d <= 0) continue;
    known = Math.max(known, d);
    if (!taken(x, z))
      spots.push([
        x,
        landHeight(x, z),
        z,
        realTrees.height[i] / 8,
        treeShape(realTrees.height[i], realTrees.crown[i], false),
      ]);
  }
  const real = spots.length;
  for (let k = 0; k < 9000 && spots.length < real + 2600; k++) {
    const x = B.x0 - 700 + hash3(k, 1, 7) * (B.x1 - B.x0 + 1400),
      z = B.z0 - 700 + hash3(k, 2, 7) * (B.z1 - B.z0 + 1400);
    if (outside(x, z) < Math.max(8, known) || Math.sin(x * 0.012) + Math.sin(z * 0.015 + x * 0.004) < 0.1) continue;
    if (taken(x, z) || (coast && seaDistance(coast, x, z) < coast.beach + 14)) continue;
    const i = Math.floor((x + HALF) / CELL),
      j = Math.floor((z + HALF) / CELL);
    const y = i >= 0 && j >= 0 && i < N && j < N ? (smooth && H[j * N + i] >= 0 ? landHeight(x, z) : H[j * N + i]) : -9;
    if (y >= 0) spots.push([x, y, z, 0.7 + hash3(k, 3, 7) * 0.7]);
  }
  const trees = new THREE.InstancedMesh(treeGeo, material, Math.max(1, spots.length));
  const m = new THREE.Matrix4();
  spots.forEach(([x, y, z, k], n) => trees.setMatrixAt(n, m.makeScale(k, k, k).setPosition(x, y, z)));
  trees.count = spots.length;
  trees.visible = !smooth;
  trees.frustumCulled = false;
  group.add(trees);
  disposables.push(treeGeo, trees);

  // ---- 海 ----
  let sea = null;
  const wave = { tide: 0, wave: 0.3, period: 4, from: 135 }; // 画面里正在过渡的海况
  let level = seaLevel(0),
    clock = 0,
    first = true;
  const movers = [];
  if (coast) {
    const dir = coast.sea === 'west' ? -1 : 1;
    // 顶点上带“离岸距离”，着色器据此画浅水和浪花
    const nx = 90,
      nz = 150;
    const geo = new THREE.PlaneGeometry(1, 1, nx, nz).rotateX(-Math.PI / 2);
    const p = geo.attributes.position,
      depth = new Float32Array(p.count);
    const xs = coast.line.map((q) => q[0]);
    const xMin = dir > 0 ? Math.min(...xs) - 60 : Math.max(...xs) + 60;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5,
        v = p.getZ(i) * 2;
      const x = xMin + dir * (dir > 0 ? u : 1 - u) ** 2.2 * 5600,
        z = Math.sign(v) * Math.abs(v) ** 1.7 * 4200;
      p.setXYZ(i, x, 0, z);
      depth[i] = -seaDistance(coast, x, z);
    }
    geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      fog: true,
      depthWrite: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uTime: shared.uTime,
        uWind: shared.uWind,
        uSkyHor: shared.uSkyHor,
        uNight: shared.uNight,
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSun: { value: 1 },
        uShore: { value: 0 },
        uWave: { value: new THREE.Vector3() },
        uDrift: { value: new THREE.Vector2() },
        uPhase: { value: 0 },
      },
      vertexShader: `attribute float depth; varying float vDepth; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){ vDepth = depth; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uTime, uNight, uSun; uniform vec2 uWind; uniform vec3 uSkyHor, uSunDir, uWave; uniform vec2 uDrift; uniform float uShore, uPhase; varying float vDepth; varying vec3 vW;
        #include <fog_pars_fragment>
        float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
        void main(){
          float off = vDepth - uShore;   // 离当前水边线多远；uWave：浪高、波数、碎浪带宽度
          if (off < -12.0) discard;      // 陆地底下的部分不画
          float dist = distance(vW, cameraPosition);
          float px = dist < 90.0 ? 0.25 : dist < 260.0 ? 1.0 : 3.0;           // 像素化的水纹，远处用大格子防闪
          vec2 q = ${smooth ? 'vW.xz' : 'floor(vW.xz / px) * px'};
          float gust = clamp(length(uWind) * 0.05 + uWave.x * 0.32, 0.12, 1.15);
          float w = vn(q * 0.11 + uDrift * 0.34) * 0.6 + vn(q * 0.42 + uDrift * 0.55) * 0.4;
          vec3 deep = vec3(0.012, 0.085, 0.135), shallow = vec3(0.07, 0.30, 0.31);
          vec3 col = mix(shallow, deep, smoothstep(4.0, 190.0, off + (w - 0.5) * 30.0));
          col *= 0.78 + w * 0.5;
          vec3 view = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(view.y, 0.0), 4.0);
          col = mix(col * (1.0 - uNight * 0.85), uSkyHor, clamp(0.10 + fres * 0.62, 0.0, 0.8) * (0.75 + w * 0.35));
          // 太阳在水面的碎光
          vec3 nrm = normalize(vec3((w - 0.5) * 0.35, 1.0, (vn(q * 0.37 + 9.0 + uTime * 0.4) - 0.5) * 0.35));
          col += vec3(1.0, 0.86, 0.62) * pow(max(dot(reflect(-uSunDir, nrm), view), 0.0), 90.0) * 1.6 * uSun;
          // 浪：平行海岸线往岸上推，岸边一圈泡沫
          float phase = off * uWave.y + uPhase + vn(q * 0.05) * 5.0;
          float strong = clamp(uWave.x * 1.1, 0.0, 1.0);
          float crest = smoothstep(0.96 - strong * 0.16, 0.99, sin(phase)) * smoothstep(uWave.z, uWave.z * 0.12, off) * step(0.52 - strong * 0.3, vn(q * 0.6 + uTime * 0.2));
          float edge = smoothstep(2.6 + strong * 5.0 + sin(uPhase + vW.z * 0.05) * (1.2 + strong * 2.4), 0.0, off) * step(0.35, vn(q * 0.9 + uTime * 0.35));
          float cap = step(1.02 - gust * 0.13, w) * step(uWave.z * 0.8, off);
          col = mix(col, vec3(0.82, 0.88, 0.90) * (1.0 - uNight * 0.75), clamp(crest * 0.8 + edge * 0.85 + cap * 0.6, 0.0, 0.92));
          gl_FragColor = vec4(col, mix(0.72, 0.97, smoothstep(0.0, 30.0, off)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    sea = new THREE.Mesh(geo, mat);
    sea.frustumCulled = false;
    group.add(sea);
    disposables.push(geo, mat);

    // 离校园最近的岸边，船和浮标都围着它
    const cz = (B.z0 + B.z1) / 2;
    const near = coast.line.reduce((a, b) => (Math.abs(b[1] - cz) < Math.abs(a[1] - cz) ? b : a));
    // 离岸 120 米左右一排浮标
    const buoyGeo = boxGeometry(modelBoxes(models.items.buoy, { glow: (y) => (y > 2.8 ? 1.5 : 0) }));
    disposables.push(buoyGeo);
    for (let i = -3; i <= 3; i++) {
      const buoy = new THREE.Mesh(buoyGeo, material);
      const x = near[0] + dir * (120 + hash3(i, 7, 9) * 30),
        z = near[1] + i * 95;
      if (seaDistance(coast, x, z) > -30) continue;
      group.add(buoy);
      movers.push((t) => {
        buoy.position.set(x, level - 0.6 + Math.sin(t * (6.283 / wave.period) + i) * (0.06 + wave.wave * 0.4), z);
        buoy.rotation.set(Math.sin(t * 0.9 + i * 2) * 0.1, i, Math.cos(t * 0.8 + i) * 0.1);
      });
    }
    const boatGeo = boxGeometry([
      { at: [0, 0, 0], size: [3.2, 1.3, 10], c: idx('roof_metal', 8) },
      { at: [0, 0.7, 5.6], size: [2, 0.9, 1.6], c: idx('roof_metal', 8) },
      { at: [0, 1.3, 0], size: [3.4, 0.25, 10.4], c: [0.75, 0.75, 0.74] },
      { at: [0, 1.5, -2.4], size: [2.4, 2.3, 3], c: [0.8, 0.8, 0.78] },
      { at: [0, 2.6, -0.88], size: [1.9, 0.7, 0.06], c: idx('glass', 9) },
      { at: [0, 3.8, -2.4], size: [2.8, 0.2, 3.4], c: idx('roof_tile', 1) },
      { at: [0, 1.5, 2], size: [0.14, 5, 0.14], c: idx('metal', 0) },
      { at: [0, 5.2, 2], size: [0.3, 0.3, 0.3], c: idx('lamp', 1), glow: 1.5, tile: 'lamp' },
    ]);
    disposables.push(boatGeo);
    for (let i = 0; i < (surroundings.scene?.boats ?? 0); i++) {
      const boat = new THREE.Mesh(boatGeo, material);
      const x = near[0] + dir * (190 + hash3(i, 1, 9) * 620),
        z = near[1] + (hash3(i, 2, 9) - 0.5) * 1300,
        a = hash3(i, 3, 9) * 6.28;
      group.add(boat);
      movers.push((t) => {
        boat.position.set(
          x + Math.sin(t * 0.02 + i) * 40,
          level - 0.35 + Math.sin(t * (5 / wave.period) + i) * (0.05 + wave.wave * 0.32),
          z + Math.cos(t * 0.02 + i) * 40,
        );
        boat.rotation.set(
          Math.sin(t * 0.8 + i) * (0.01 + wave.wave * 0.05),
          a,
          Math.sin(t * 1.1 + i * 2) * (0.02 + wave.wave * 0.08),
        );
      });
    }
  }

  return {
    group,
    /**
     * 海岸上的点（米）：along 是从校园附近沿岸往南走多少米，off 是离当前水边线多远（正数朝海）。没有海时为 null
     */
    shore: coast
      ? (along, off) => {
          const L = coast.line,
            z = (B.z0 + B.z1) / 2 + along,
            i = Math.max(
              1,
              L.findIndex((q) => q[1] >= z),
            ),
            [ax, az] = L[i - 1],
            [bx, bz] = L[i];
          const t = Math.min(1, Math.max(0, (z - az) / (bz - az))),
            l = Math.hypot(bx - ax, bz - az),
            dir = coast.sea === 'west' ? -1 : 1,
            d = waterline(level) + off;
          return {
            x: ax + (bx - ax) * t + ((bz - az) / l) * dir * d,
            z: az + (bz - az) * t - ((bx - ax) / l) * dir * d,
            y: Math.max(level - 0.05, beachY(d)),
          };
        }
      : null,
    /** 公交站的位置和站名（米），给标签用 */
    stops: stops.spots,
    /** 细腻画风：外围的树交给统一的树模型画 */
    trees: smooth
      ? spots.map(([x, y, z, k, size], n) => ({
          x: x / s,
          y: y / s,
          z: z / s,
          h: Math.round(2 + k * 2),
          r: 1.6 + k,
          ...size,
          kind: hash3(n, 5, 7) < (y > 12 ? 0.55 : 0.2) ? 'evergreen' : 'plain',
          seed: n % 997,
        }))
      : [],
    /** @param {{tide:number, wave:number, period:number, from:number}} [target] 当前海况，见 weather/marine.js；画面慢慢过渡过去 */
    update(env, target) {
      const t = shared.uTime.value,
        dt = Math.min(1, t - clock);
      clock = t;
      if (sea) {
        const u = sea.material.uniforms,
          k = first ? 1 : 1 - Math.exp(-dt * 0.9);
        if (target) {
          for (const key of ['tide', 'wave', 'period']) wave[key] += (target[key] - wave[key]) * k;
          wave.from = target.from;
          first = false;
        }
        level = seaLevel(wave.tide);
        sea.position.y = level;
        u.uShore.value = waterline(level);
        const T = THREE.MathUtils.clamp(wave.period, 2.5, 11),
          rate = 6.283 / T; // 浅水里波速约 5.4 米/秒
        u.uWave.value.set(wave.wave, rate / 5.4, 14 + wave.wave * 55);
        u.uPhase.value = (u.uPhase.value + rate * dt) % 6.2831853;
        const to = ((wave.from + 180) * Math.PI) / 180,
          v = 0.7 + wave.wave * 0.9; // 浪往哪边走
        u.uDrift.value.x -= Math.sin(to) * v * dt;
        u.uDrift.value.y += Math.cos(to) * v * dt;
      }
      for (const f of movers) f(t);
      if (sea) {
        sea.material.uniforms.uSunDir.value.copy(env.sunDir);
        sea.material.uniforms.uSun.value = Math.max(0, 1 - env.params.cloud * 1.1) * (env.sunDir.y > 0 ? 1 : 0);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
