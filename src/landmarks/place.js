// 地标放置：经纬度锚点 -> 世界方块坐标，按 heading 旋转，计算占地、清场，最后写入世界。
import { parseVox, mergeModels } from './vox.js';
import { checkVoxSpec, validateManifest } from './manifest.js';
import { rasterMask } from '../engine/raster.js';

const DEG = Math.PI / 180;

/**
 * 把一个地标变成世界里的方块列表。
 * 约定：vox 坐标 X=东、Y=北、Z=上；原点 = 整组包围盒底面中心；z=0 是地面层（对应世界 y=0）。
 * heading：俯视顺时针旋转角度（= 模型 +Y 指向的方位角）。0 表示正门（-Y）朝南。
 *
 * @param {object} entry manifest 里的一项
 * @param {ReturnType<typeof mergeModels>} merged
 * @param {{toLocal:(lat:number, lon:number)=>[number,number]}} projection
 * @param {{voxelSize:number}} cfg
 */
export function prepareLandmark(entry, merged, projection, cfg) {
  const s = cfg.voxelSize;
  const { W, D, H, voxels } = merged;
  const [px, pz] = projection.toLocal(entry.lat, entry.lon);
  const off = entry.offset || {};
  // 锚点（米）；heading 为 0 且 voxelSize=1 时对齐到整米，保证体素和网格完全重合
  let ax = px + (off.east || 0),
    az = pz - (off.north || 0);
  const heading = (((entry.heading || 0) % 360) + 360) % 360;
  if (heading % 90 === 0) {
    ax = Math.round(ax / s) * s;
    az = Math.round(az / s) * s;
  }
  const up = off.up || 0;
  const cos = Math.cos(heading * DEG),
    sin = Math.sin(heading * DEG);

  // 旋转后的占地包围盒（米）
  const corners = [
    [-W / 2, -D / 2],
    [W / 2, -D / 2],
    [W / 2, D / 2],
    [-W / 2, D / 2],
  ].map(([vx, vy]) => {
    const lx = vx,
      lz = -vy; // vox(x,y) -> three(x,-y)
    return [ax + lx * cos - lz * sin, az + lx * sin + lz * cos];
  });
  const bx0 = Math.floor(Math.min(...corners.map((c) => c[0])) / s),
    bx1 = Math.ceil(Math.max(...corners.map((c) => c[0])) / s);
  const bz0 = Math.floor(Math.min(...corners.map((c) => c[1])) / s),
    bz1 = Math.ceil(Math.max(...corners.map((c) => c[1])) / s);
  const fw = bx1 - bx0 + 1,
    fh = bz1 - bz0 + 1;
  const footprint = new Uint8Array(fw * fh);
  const yMax = Math.ceil((H + up) / s);
  const xs = [],
    ys = [],
    zs = [],
    vs = [];
  let topY = 0;

  // 逆映射采样：每个目标格子找源体素（最近邻），任意角度旋转都不会出现空洞
  for (let bz = bz0; bz <= bz1; bz++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      const mx = (bx + 0.5) * s - ax,
        mz = (bz + 0.5) * s - az;
      const lx = mx * cos + mz * sin,
        lz = -mx * sin + mz * cos; // 逆旋转
      const vx = Math.floor(lx + W / 2),
        vy = Math.floor(-lz + D / 2);
      if (vx < 0 || vy < 0 || vx >= W || vy >= D) continue;
      let any = false;
      for (let by = 0; by <= yMax; by++) {
        const vz = Math.floor((by + 0.5) * s - up);
        if (vz < 0 || vz >= H) continue;
        const v = voxels[(vz * D + vy) * W + vx];
        if (!v) continue;
        xs.push(bx);
        ys.push(by);
        zs.push(bz);
        vs.push(v);
        if (by > topY) topY = by;
        any = true;
      }
      if (any) footprint[(bz - bz0) * fw + (bx - bx0)] = 1;
    }
  }
  return {
    id: entry.id,
    name: entry.name,
    osmId: entry.osmId,
    heading,
    anchor: { x: ax / s, z: az / s, lat: entry.lat, lon: entry.lon },
    size: { x: W, y: H, z: D },
    corners: corners.map(([x, z]) => [x / s, z / s]),
    box: { x0: bx0, z0: bz0, x1: bx1, z1: bz1, y1: topY },
    footprint: { x0: bx0, z0: bz0, w: fw, h: fh, mask: footprint },
    clearOverlap: entry.clearOverlap,
    blocks: { x: Int32Array.from(xs), y: Int32Array.from(ys), z: Int32Array.from(zs), v: Uint8Array.from(vs) },
  };
}

/** 占地格子里有多少落在地标占地内 */
function overlapCells(mask, fp) {
  let n = 0;
  for (let j = 0; j < mask.h; j++) {
    const z = mask.z0 + j - fp.z0;
    if (z < 0 || z >= fp.h) continue;
    for (let i = 0; i < mask.w; i++) {
      if (!mask.mask[j * mask.w + i]) continue;
      const x = mask.x0 + i - fp.x0;
      if (x >= 0 && x < fp.w && fp.mask[z * fp.w + x]) n++;
    }
  }
  return n;
}

/**
 * 找出需要被清除的自动生成建筑：和任一地标占地重叠超过阈值。
 * @returns {Array<{id:string, name?:string, landmark:string, ratio:number}>}
 */
export function findClearedBuildings(buildings, landmarks, cfg) {
  const out = [];
  for (const b of buildings) {
    const m = rasterMask([b.footprint, ...(b.holes || [])], cfg.voxelSize);
    if (!m.count) continue;
    for (const lm of landmarks) {
      const f = lm.footprint;
      if (m.x0 > f.x0 + f.w || m.x0 + m.w < f.x0 || m.z0 > f.z0 + f.h || m.z0 + m.h < f.z0) continue;
      const ratio = overlapCells(m, f) / m.count;
      const threshold = lm.clearOverlap ?? cfg.landmarkOverlap;
      if (ratio > threshold) {
        out.push({ id: b.id, name: b.name, landmark: lm.id, ratio });
        break;
      }
    }
  }
  return out;
}

/** 写入世界：先清空占地上方（树、路灯等），再放入地标方块 */
export function stampLandmark(world, lm) {
  const f = lm.footprint;
  for (let j = 0; j < f.h; j++)
    for (let i = 0; i < f.w; i++) {
      if (f.mask[j * f.w + i]) world.clearColumn(f.x0 + i, f.z0 + j, 1);
    }
  const { x, y, z, v } = lm.blocks;
  for (let k = 0; k < v.length; k++) world.set(x[k], y[k], z[k], v[k]);
}

/**
 * 解析并检查一个地标文件；失败时抛错，规范问题作为 warnings 返回。
 * @param {object} entry @param {ArrayBuffer} buffer
 */
export function loadLandmarkVox(entry, buffer) {
  const parsed = parseVox(buffer);
  const merged = mergeModels(parsed);
  const warnings = checkVoxSpec(parsed, merged, buffer.byteLength).map((w) => `[地标 ${entry.id}] ${w}`);
  return { merged, warnings };
}

export { validateManifest };
