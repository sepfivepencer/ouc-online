// 公交站：候车亭 + 站牌，立在离站点最近的马路边上，顺着马路。站名和位置来自 district.json。
import * as THREE from 'three';
import { boxGeometry } from './boxModel.js';
import { idx } from './palette.js';

const STEEL = [0.42, 0.46, 0.5],
  BLUE = [0.03, 0.16, 0.42],
  WHITE = [0.82, 0.84, 0.86],
  RED = [0.6, 0.05, 0.04];

/** 原点在站台中央地面，-z 一侧是马路 */
const stopGeometry = () =>
  boxGeometry([
    { at: [0, 0, 0], size: [5.4, 0.14, 1.9], c: idx('paving', 3), tile: 'paving' },
    ...[-2.2, 0, 2.2].map((x) => ({ at: [x, 0.14, 0.7], size: [0.12, 2.5, 0.12], c: STEEL, tile: 'metal' })),
    { at: [0, 2.6, 0.2], size: [5.2, 0.14, 1.7], c: BLUE, tile: 'metal' },
    { at: [0, 2.74, 0.2], size: [4.9, 0.1, 1.4], c: WHITE, tile: 'metal' },
    { at: [-1.1, 0.5, 0.72], size: [2, 1.5, 0.06], c: BLUE, tile: 'metal' },
    { at: [-1.1, 0.62, 0.68], size: [1.8, 1.26, 0.02], c: WHITE, glow: 0.5 },
    { at: [1.1, 0.56, 0.5], size: [1.9, 0.08, 0.42], c: idx('wood', 3), tile: 'wood' },
    ...[0.4, 1.8].map((x) => ({ at: [x, 0.14, 0.5], size: [0.08, 0.42, 0.3], c: STEEL, tile: 'metal' })),
    { at: [3.2, 0, -0.5], size: [0.09, 2.9, 0.09], c: STEEL, tile: 'metal' },
    { at: [3.2, 2.1, -0.5], size: [0.7, 0.8, 0.07], c: BLUE, tile: 'metal' },
    { at: [3.2, 2.62, -0.5], size: [0.72, 0.22, 0.09], c: RED, tile: 'metal' },
  ]);

/** 离 (x, z) 最近的马路：路上的点、方向、路宽 */
export function nearestRoad(roads, x, z, max = 40) {
  let best = null,
    bd = max;
  for (const r of roads) {
    if (r.kind === 'path' || r.kind === 'steps') continue;
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1],
        [bx, bz] = r.points[i],
        dx = bx - ax,
        dz = bz - az,
        l = Math.hypot(dx, dz);
      if (l < 0.5) continue;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (l * l))),
        px = ax + dx * t,
        pz = az + dz * t,
        d = Math.hypot(px - x, pz - z);
      if (d < bd) {
        bd = d;
        best = { x: px, z: pz, dx: dx / l, dz: dz / l, width: r.width, distance: d };
      }
    }
  }
  return best;
}

/** 站台的位置和朝向：靠站点那一侧的路边。找不到马路就放在原处 */
export function placeStop(stop, roads) {
  const r = nearestRoad(roads, stop.x, stop.z);
  if (!r) return { x: stop.x, z: stop.z, rot: 0 };
  let nx = -r.dz,
    nz = r.dx;
  if ((stop.x - r.x) * nx + (stop.z - r.z) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  const d = Math.max(r.distance, r.width / 2 + 2.6);
  return { x: r.x + nx * d, z: r.z + nz * d, rot: Math.atan2(nx, nz) };
}

/**
 * @param {THREE.Object3D} parent 单位米的组
 * @param {Array<{name:string,x:number,z:number}>} stops
 * @param {(x:number, z:number)=>number} groundY
 * @returns {{spots:Array<{name:string,x:number,z:number,y:number}>, dispose:()=>void}}
 */
export function createBusStops(parent, material, stops, roads, groundY) {
  const geo = stopGeometry(),
    mesh = new THREE.InstancedMesh(geo, material, Math.max(1, stops.length));
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1);
  const spots = stops.map((s, i) => {
    const p = placeStop(s, roads),
      y = groundY(p.x, p.z);
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, y, p.z), q.setFromAxisAngle(up, p.rot), one));
    return { name: s.name, x: p.x, z: p.z, y };
  });
  mesh.count = stops.length;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return {
    spots,
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mesh.dispose();
    },
  };
}
