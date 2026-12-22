// 出生点：打开学校时人站在哪、朝哪边看。
import { typeName } from '../engine/palette.js';
import { createProjection } from '../data/projection.js';

/** 找一个适合出生的位置：从 (x, z) 向外螺旋，优先路面和铺装 */
export function findSpawn(world, x0, z0, maxR = 120) {
  let fallback = null;
  for (let r = 0; r <= maxR; r += 2) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.floor(x0 + Math.cos(a) * r) + 0.5, z = Math.floor(z0 + Math.sin(a) * r) + 0.5;
      if (world.get(Math.floor(x), 1, Math.floor(z))) continue;
      const t = typeName(world.get(Math.floor(x), 0, Math.floor(z)));
      if (t === 'road' || t === 'paving') return { x, z };
      if (!fallback && t === 'grass') fallback = { x, z };
    }
  }
  return fallback || { x: x0, z: z0 };
}

/**
 * 打开学校时的位置和朝向：manifest 指定了 spawn 就用它；否则有地标站在第一个地标正前方，没有地标在校园中心附近的路上。
 * @param {{world:object, result:object, campus:object, config:object, spawn?:{lat:number, lon:number, facing:number}|null}} view
 * @returns {{x:number, z:number, yaw:number}} 方块坐标；yaw 是角色朝向（弧度，0 = 朝南）
 */
export function startPoint({ world, result, campus, config, spawn }) {
  if (spawn) {
    const [x, z] = createProjection(campus.origin).toLocal(spawn.lat, spawn.lon);
    return { ...findSpawn(world, x / config.voxelSize, z / config.voxelSize), yaw: Math.PI - (spawn.facing * Math.PI) / 180 };
  }
  const lm = result.landmarks[0], b = result.bounds;
  const at = lm ? findSpawn(world, lm.anchor.x, lm.box.z1 + 4) : findSpawn(world, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
  return { ...at, yaw: Math.PI };
}
