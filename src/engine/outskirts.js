// 校园边界以外：真实高程的方块地形、沙滩、海面、远处的树，还有海鸥和渔船。没有外围数据的学校是一片平地。
import * as THREE from 'three';
import { boxGeometry, modelBoxes, paletteRgb } from './boxModel.js';
import models from '../../data/assets/models.json';
import { TILE_ID } from './tiles.js';
import { idx } from './palette.js';
import { hash3 } from './rng.js';
import { hexRgb } from '../smooth/builder.js';
import { seaDistance } from './coast.js';

const CELL = 32;         // 地形格子（米）
const SEA_Y = -0.55;

function decodeHeights(t) {
  if (!t) return () => 0;
  const bin = atob(t.data);
  const n = t.size, half = n / 2;
  const at = (i, j) => bin.charCodeAt(Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))) * t.step;
  return (x, z) => { // 双线性插值
    const u = x / t.cell + half - 0.5, v = z / t.cell + half - 0.5;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/** 地形没有需要磨圆的棱：把边距属性填成很远 */
function farEdges(g, n) {
  for (const k of ['bev', 'occ']) g.setAttribute(k, new THREE.BufferAttribute(new Uint16Array(n * 4).fill(25600), 4));
  g.setAttribute('uvm', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
}

export function createOutskirts(parent, material, shared, { surroundings, bounds, voxelSize: s, smooth = false }) {
  const FLAT_Y = smooth ? 0.97 : 0.45; // 平地比校园地面略低，避免重叠闪烁
  const group = new THREE.Group();
  group.name = 'outskirts';
  group.scale.setScalar(1 / s);
  parent.add(group);
  const disposables = [];
  const coast = surroundings?.coast ?? null;
  const rawHeight = decodeHeights(surroundings?.terrain);
  const B = { x0: bounds.x0 * s, x1: (bounds.x1 + 1) * s, z0: bounds.z0 * s, z1: (bounds.z1 + 1) * s };
  const outside = (x, z) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1));
  const HALF = 3840;
  const N = (HALF * 2) / CELL;

  // 离校园 250 米内压平，再往外逐渐过渡到真实高度
  const landHeight = (x, z) => FLAT_Y + Math.max(0, rawHeight(x, z) - 8) * THREE.MathUtils.smoothstep(outside(x, z), 180, 900);

  // ---- 地形：每格一个方柱，只画顶面和高出邻居的侧面 ----
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
    if (coast && seaDistance(coast, x, z) < 30) { H[j * N + i] = -9; continue; }
    const h = landHeight(x, z) - FLAT_Y;
    H[j * N + i] = smooth ? h + FLAT_Y : h < 3 ? FLAT_Y : FLAT_Y + Math.round(h / 4) * 4;
  }
  const pos = [], nrm = [], col = [], tile = [], index = [];
  const quad = (a, b, c, d, n, rgb, t) => {
    const k = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) { nrm.push(...n); col.push(...rgb); tile.push(t); }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const GRASS = smooth ? hexRgb('#69a548') : paletteRgb(idx('grass', 1)), WOODS = paletteRgb(idx('foliage', 0)), ROCK = paletteRgb(idx('stone', 15));
  if (smooth) { // 细腻画风：连续起伏的地面，颜色随高度和坡度渐变
    const HILL = hexRgb('#4f8a45'), STONE = hexRgb('#8f8c80');
    const V = (i, j) => {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, y = landHeight(x, z);
      const n = new THREE.Vector3(landHeight(x - 24, z) - landHeight(x + 24, z), 48, landHeight(x, z - 24) - landHeight(x, z + 24)).normalize();
      const up = THREE.MathUtils.smoothstep(y, 6, 45), rock = THREE.MathUtils.smoothstep(y, 170, 260) * THREE.MathUtils.smoothstep(1 - n.y, 0.05, 0.2);
      const f = 0.92 + hash3(i, 1, j) * 0.14;
      return { p: [x, y, z], n: n.toArray(), c: GRASS.map((g, k) => ((g + (HILL[k] - g) * up) * (1 - rock) + STONE[k] * rock) * f) };
    };
    const id = new Map();
    const vert = (i, j) => {
      const k = j * (N + 1) + i;
      if (!id.has(k)) { const v = V(i, j); id.set(k, pos.length / 3); pos.push(...v.p); nrm.push(...v.n); col.push(...v.c); tile.push(TILE_ID.grass_top); }
      return id.get(k);
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (H[j * N + i] < 0) continue;
      const x0 = -HALF + i * CELL, z0 = -HALF + j * CELL;
      if (x0 >= B.x0 && x0 + CELL <= B.x1 && z0 >= B.z0 && z0 + CELL <= B.z1) continue;
      if (x0 + CELL > B.x0 && x0 < B.x1 && z0 + CELL > B.z0 && z0 < B.z1) { // 压着校园边线：只画外面的部分
        const X = [x0, ...[B.x0, B.x1].filter((v) => v > x0 && v < x0 + CELL), x0 + CELL], Z = [z0, ...[B.z0, B.z1].filter((v) => v > z0 && v < z0 + CELL), z0 + CELL];
        for (let q = 0; q < Z.length - 1; q++) for (let p = 0; p < X.length - 1; p++) {
          if (outside((X[p] + X[p + 1]) / 2, (Z[q] + Z[q + 1]) / 2) > 0) quad([X[p], FLAT_Y, Z[q + 1]], [X[p + 1], FLAT_Y, Z[q + 1]], [X[p + 1], FLAT_Y, Z[q]], [X[p], FLAT_Y, Z[q]], [0, 1, 0], GRASS, TILE_ID.grass_top);
        }
        continue;
      }
      const a = vert(i, j + 1), b = vert(i + 1, j + 1), c = vert(i + 1, j), d = vert(i, j);
      index.push(a, b, c, a, c, d);
    }
  } else for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const y = H[j * N + i];
    if (y < 0) continue;
    const x0 = -HALF + i * CELL, z0 = -HALF + j * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    if (x0 >= B.x0 && x1 <= B.x1 && z0 >= B.z0 && z1 <= B.z1) continue; // 校园里面不画
    const r = hash3(i, 3, j);
    const base = y > 200 && r < 0.35 ? ROCK : y > 12 || r < 0.12 ? WOODS : GRASS;
    const f = 0.82 + hash3(i, 1, j) * 0.3;
    const rgb = base.map((v) => v * f);
    const t = base === ROCK ? TILE_ID.stone : base === WOODS ? TILE_ID.leaves_evergreen : TILE_ID.grass_top;
    quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], rgb, t);
    const side = rgb.map((v) => v * 0.8);
    const nb = (a, b) => (a < 0 || b < 0 || a >= N || b >= N ? -9 : Math.max(-3, H[b * N + a]));
    let h = nb(i + 1, j); if (h < y) quad([x1, h, z1], [x1, h, z0], [x1, y, z0], [x1, y, z1], [1, 0, 0], side, t);
    h = nb(i - 1, j); if (h < y) quad([x0, h, z0], [x0, h, z1], [x0, y, z1], [x0, y, z0], [-1, 0, 0], side, t);
    h = nb(i, j + 1); if (h < y) quad([x0, h, z1], [x1, h, z1], [x1, y, z1], [x0, y, z1], [0, 0, 1], side, t);
    h = nb(i, j - 1); if (h < y) quad([x1, h, z0], [x0, h, z0], [x0, y, z0], [x1, y, z0], [0, 0, -1], side, t);
  }

  // ---- 沙滩：沿海岸线的一条带子，从草地斜着伸进海里 ----
  if (coast) {
    const dir = coast.sea === 'west' ? -1 : 1;
    const profile = [[-74, 0.62, GRASS, 'grass_top'], [-coast.beach, 0.7, GRASS, 'grass_top'], [-coast.beach, 0.7, null, 'sand'], [-4, 0.35, null, 'sand'], [9, -0.85, null, 'sand'], [70, -7, null, 'sand']];
    const SAND = smooth ? hexRgb('#ecd9a8') : paletteRgb(idx('wall', 9)), WETSAND = SAND.map((v) => v * 0.62);
    const L = coast.line;
    // 折点处用相邻两段法线的平均，带子不会断开
    const nr = L.map((_, i) => {
      let nx = 0, nz = 0;
      for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
        if (!L[a] || !L[b]) continue;
        const l = Math.hypot(L[b][0] - L[a][0], L[b][1] - L[a][1]);
        nx += ((L[b][1] - L[a][1]) / l) * dir; nz -= ((L[b][0] - L[a][0]) / l) * dir;
      }
      const l = Math.hypot(nx, nz);
      return [nx / l, nz / l];
    });
    for (let i = 0; i < L.length - 1; i++) for (let k = 0; k < profile.length - 1; k++) {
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

  // ---- 外围的树：近处 700 米内 ----
  const treeGeo = boxGeometry([
    { at: [0, 0, 0], size: [.8, 4, .8], c: idx('trunk', 1), tile: 'bark' },
    { at: [0, 3, 0], size: [5, 3, 5], c: idx('foliage', 1), tile: 'leaves' }, { at: [0, 6, 0], size: [3.4, 2, 3.4], c: idx('foliage', 3), tile: 'leaves' }
  ]);
  const spots = [];
  for (let k = 0; k < 9000 && spots.length < 2600; k++) {
    const x = B.x0 - 700 + hash3(k, 1, 7) * (B.x1 - B.x0 + 1400), z = B.z0 - 700 + hash3(k, 2, 7) * (B.z1 - B.z0 + 1400);
    if (outside(x, z) < 8 || Math.sin(x * 0.012) + Math.sin(z * 0.015 + x * 0.004) < 0.1) continue;
    if (coast && seaDistance(coast, x, z) < coast.beach + 14) continue;
    const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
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
  const movers = [];
  if (coast) {
    const dir = coast.sea === 'west' ? -1 : 1;
    // 顶点上带“离岸距离”，着色器据此画浅水和浪花
    const nx = 90, nz = 150;
    const geo = new THREE.PlaneGeometry(1, 1, nx, nz).rotateX(-Math.PI / 2);
    const p = geo.attributes.position, depth = new Float32Array(p.count);
    const xs = coast.line.map((q) => q[0]);
    const xMin = dir > 0 ? Math.min(...xs) - 60 : Math.max(...xs) + 60;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, v = p.getZ(i) * 2;
      const x = xMin + dir * (dir > 0 ? u : 1 - u) ** 2.2 * 5600, z = Math.sign(v) * Math.abs(v) ** 1.7 * 4200;
      p.setXYZ(i, x, SEA_Y, z);
      depth[i] = -seaDistance(coast, x, z);
    }
    geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, fog: true, depthWrite: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.uTime, uWind: shared.uWind, uSkyHor: shared.uSkyHor, uNight: shared.uNight, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: 1 } },
      vertexShader: `attribute float depth; varying float vDepth; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){ vDepth = depth; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uTime, uNight, uSun; uniform vec2 uWind; uniform vec3 uSkyHor, uSunDir; varying float vDepth; varying vec3 vW;
        #include <fog_pars_fragment>
        float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
        void main(){
          if (vDepth < -12.0) discard; // 陆地底下的部分不画
          float dist = distance(vW, cameraPosition);
          float px = dist < 90.0 ? 0.25 : dist < 260.0 ? 1.0 : 3.0;           // 像素化的水纹，远处用大格子防闪
          vec2 q = ${smooth ? 'vW.xz' : 'floor(vW.xz / px) * px'};
          float gust = clamp(length(uWind) * 0.09, 0.15, 1.0);
          float w = vn(q * 0.11 + uTime * vec2(-0.32, 0.12)) * 0.6 + vn(q * 0.42 - uTime * vec2(0.5, -0.22)) * 0.4;
          vec3 deep = vec3(0.012, 0.085, 0.135), shallow = vec3(0.07, 0.30, 0.31);
          vec3 col = mix(shallow, deep, smoothstep(4.0, 190.0, vDepth + (w - 0.5) * 30.0));
          col *= 0.78 + w * 0.5;
          vec3 view = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(view.y, 0.0), 4.0);
          col = mix(col * (1.0 - uNight * 0.85), uSkyHor, clamp(0.10 + fres * 0.62, 0.0, 0.8) * (0.75 + w * 0.35));
          // 太阳在水面的碎光
          vec3 nrm = normalize(vec3((w - 0.5) * 0.35, 1.0, (vn(q * 0.37 + 9.0 + uTime * 0.4) - 0.5) * 0.35));
          col += vec3(1.0, 0.86, 0.62) * pow(max(dot(reflect(-uSunDir, nrm), view), 0.0), 90.0) * 1.6 * uSun;
          // 浪：平行海岸线往岸上推，岸边一圈泡沫
          float phase = vDepth * 0.20 + uTime * 0.55 + vn(q * 0.05) * 5.0;
          float crest = smoothstep(0.90, 0.985, sin(phase)) * smoothstep(75.0, 8.0, vDepth) * step(0.32, vn(q * 0.6 + uTime * 0.2));
          float edge = smoothstep(5.5 + sin(uTime * 0.55 + vW.z * 0.05) * 3.0, 0.0, vDepth) * step(0.35, vn(q * 0.9 + uTime * 0.35));
          float cap = step(1.02 - gust * 0.13, w) * step(60.0, vDepth);
          col = mix(col, vec3(0.82, 0.88, 0.90) * (1.0 - uNight * 0.75), clamp(crest * 0.8 + edge * 0.85 + cap * 0.6, 0.0, 0.92));
          gl_FragColor = vec4(col, mix(0.72, 0.97, smoothstep(0.0, 30.0, vDepth)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`
    });
    sea = new THREE.Mesh(geo, mat);
    sea.frustumCulled = false;
    group.add(sea);
    disposables.push(geo, mat);

    // 离校园最近的岸边，海鸥和船都围着它
    const cz = (B.z0 + B.z1) / 2;
    const near = coast.line.reduce((a, b) => (Math.abs(b[1] - cz) < Math.abs(a[1] - cz) ? b : a));
    const W = [0.75, 0.77, 0.8], K = [0.05, 0.05, 0.06];
    const bodyGeo = boxGeometry([{ at: [0, 0, 0], size: [.22, .2, .7], c: W }, { at: [0, .1, .42], size: [.17, .17, .2], c: W }, { at: [0, .13, .56], size: [.06, .05, .12], c: [.8, .4, .03] }]);
    const wingGeo = boxGeometry([{ at: [.42, .1, 0], size: [.8, .05, .3], c: [.55, .58, .62] }, { at: [.95, .1, -.03], size: [.35, .05, .2], c: K }]);
    disposables.push(bodyGeo, wingGeo);
    for (let i = 0; i < (surroundings.scene?.gulls ?? 0); i++) {
      const bird = new THREE.Group();
      const l = new THREE.Mesh(wingGeo, material), r = new THREE.Mesh(wingGeo, material);
      r.rotation.y = Math.PI;
      const rw = new THREE.Group(); rw.add(r);
      bird.add(new THREE.Mesh(bodyGeo, material), l, rw);
      group.add(bird);
      const cx = near[0] - dir * (20 + hash3(i, 1, 5) * 150), c2 = near[1] + (hash3(i, 2, 5) - .5) * 420, rad = 14 + hash3(i, 3, 5) * 42, y = 11 + hash3(i, 4, 5) * 26, sp = (0.16 + hash3(i, 5, 5) * 0.16) * (i % 2 ? 1 : -1);
      movers.push((t) => {
        const a = t * sp + i * 1.7;
        bird.position.set(cx + Math.cos(a) * rad, y + Math.sin(t * 0.5 + i) * 2, c2 + Math.sin(a) * rad * 0.7);
        bird.rotation.y = Math.atan2(-Math.sin(a) * Math.sign(sp), Math.cos(a) * 0.7 * Math.sign(sp));
        const flap = Math.sin(t * 7 + i) * 0.5 * Math.max(0, Math.sin(t * 0.6 + i * 2)) + 0.12; // 扇几下，滑翔一会
        l.rotation.z = flap; rw.rotation.z = -flap;
      });
    }
    // 离岸 120 米左右一排浮标
    const buoyGeo = boxGeometry(modelBoxes(models.items.buoy, { glow: (y) => (y > 2.8 ? 1.5 : 0) }));
    disposables.push(buoyGeo);
    for (let i = -3; i <= 3; i++) {
      const buoy = new THREE.Mesh(buoyGeo, material);
      const x = near[0] + dir * (120 + hash3(i, 7, 9) * 30), z = near[1] + i * 95;
      if (seaDistance(coast, x, z) > -30) continue;
      group.add(buoy);
      movers.push((t) => {
        buoy.position.set(x, SEA_Y - 0.6 + Math.sin(t * 1.1 + i) * 0.22, z);
        buoy.rotation.set(Math.sin(t * 0.9 + i * 2) * 0.1, i, Math.cos(t * 0.8 + i) * 0.1);
      });
    }
    const boatGeo = boxGeometry([
      { at: [0, 0, 0], size: [3.2, 1.3, 10], c: idx('roof_metal', 8) }, { at: [0, .7, 5.6], size: [2, .9, 1.6], c: idx('roof_metal', 8) }, { at: [0, 1.3, 0], size: [3.4, .25, 10.4], c: [.75, .75, .74] },
      { at: [0, 1.5, -2.4], size: [2.4, 2.3, 3], c: [.8, .8, .78] }, { at: [0, 2.6, -.88], size: [1.9, .7, .06], c: idx('glass', 9) }, { at: [0, 3.8, -2.4], size: [2.8, .2, 3.4], c: idx('roof_tile', 1) },
      { at: [0, 1.5, 2], size: [.14, 5, .14], c: idx('metal', 0) }, { at: [0, 5.2, 2], size: [.3, .3, .3], c: idx('lamp', 1), glow: 1.5, tile: 'lamp' }
    ]);
    disposables.push(boatGeo);
    for (let i = 0; i < (surroundings.scene?.boats ?? 0); i++) {
      const boat = new THREE.Mesh(boatGeo, material);
      const x = near[0] + dir * (190 + hash3(i, 1, 9) * 620), z = near[1] + (hash3(i, 2, 9) - .5) * 1300, a = hash3(i, 3, 9) * 6.28;
      group.add(boat);
      movers.push((t) => {
        boat.position.set(x + Math.sin(t * 0.02 + i) * 40, SEA_Y - 0.35 + Math.sin(t * 0.9 + i) * 0.18, z + Math.cos(t * 0.02 + i) * 40);
        boat.rotation.set(Math.sin(t * 0.8 + i) * 0.03, a, Math.sin(t * 1.1 + i * 2) * 0.05);
      });
    }
  }

  return {
    group,
    /** 细腻画风：外围的树交给统一的树模型画 */
    trees: smooth ? spots.map(([x, y, z, k], n) => ({ x: x / s, y: y / s, z: z / s, h: Math.round(2 + k * 2), r: 1.6 + k, kind: hash3(n, 5, 7) < (y > 12 ? 0.55 : 0.2) ? 'evergreen' : 'plain', seed: n % 997 })) : [],
    update(env) {
      const t = shared.uTime.value;
      for (const f of movers) f(t);
      if (sea) {
        sea.material.uniforms.uSunDir.value.copy(env.sunDir);
        sea.material.uniforms.uSun.value = Math.max(0, 1 - env.params.cloud * 1.1) * (env.sunDir.y > 0 ? 1 : 0);
      }
    },
    dispose() { group.removeFromParent(); for (const d of disposables) d.dispose(); }
  };
}
