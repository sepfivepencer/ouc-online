// 角色物理：轴分离的 AABB 碰撞、重力、自动上一格台阶。世界坐标 1 格 = 1 单位。
import { isSolid } from './palette.js';

export const PLAYER = { width: 0.6, height: 1.8, eye: 1.62 };

/** 世界里的某格是否挡路（y<0 视为实心） */
export function solidAt(world, x, y, z) {
  if (y < 0) return true;
  return isSolid(world.get(Math.floor(x), Math.floor(y), Math.floor(z)));
}

function boxHits(world, minX, minY, minZ, maxX, maxY, maxZ) {
  const e = 1e-4;
  for (let y = Math.floor(minY + e); y <= Math.floor(maxY - e); y++)
    for (let z = Math.floor(minZ + e); z <= Math.floor(maxZ - e); z++)
      for (let x = Math.floor(minX + e); x <= Math.floor(maxX - e); x++)
        if (y < 0 || isSolid(world.get(x, y, z))) return true;
  return false;
}

/** 以脚底中心 p 为基准的包围盒是否和方块重叠 */
export function collides(world, p, size = PLAYER) {
  const h = size.width / 2;
  return boxHits(world, p.x - h, p.y, p.z - h, p.x + h, p.y + size.height, p.z + h);
}

/**
 * 推进一步。body: { pos:{x,y,z}, vel:{x,y,z}, onGround:boolean }
 * @param {{gravity?:number, stepHeight?:number}} [opts]
 * @returns {{stepped:boolean}}
 */
export function stepBody(world, body, dt, opts = {}) {
  const g = opts.gravity ?? 28;
  const stepH = opts.stepHeight ?? 1;
  const size = opts.size ?? PLAYER;
  body.vel.y = Math.max(body.vel.y - g * dt, -50);
  let stepped = false;

  // 竖直方向
  const p = body.pos;
  const dy = body.vel.y * dt;
  p.y += dy;
  body.onGround = false;
  if (collides(world, p, size)) {
    if (dy < 0) {
      p.y = Math.floor(p.y) + 1;
      body.onGround = true;
    } else p.y = Math.floor(p.y + size.height) - size.height - 1e-3; // 头顶到方块：退回到它下面
    // 极少数情况下仍然卡住：往上抬
    let guard = 0;
    while (collides(world, p, size) && guard++ < 4) p.y = Math.floor(p.y) + 1;
    body.vel.y = 0;
  }

  // 水平方向：先 x 后 z；被挡住时尝试自动上台阶
  for (const axis of ['x', 'z']) {
    const d = body.vel[axis] * dt;
    if (!d) continue;
    const old = p[axis];
    p[axis] += d;
    if (!collides(world, p, size)) continue;
    let ok = false;
    if (body.onGround || stepped) {
      for (let s = 0.5; s <= stepH + 1e-6; s += 0.5) {
        const y0 = p.y;
        p.y = Math.floor(y0 + s + 1e-6);
        if (p.y - y0 > stepH + 1e-6) {
          p.y = y0;
          break;
        }
        if (!collides(world, p, size)) {
          ok = true;
          stepped = true;
          break;
        }
        p.y = y0;
      }
    }
    if (!ok) {
      // 贴墙：退回到刚好接触的位置
      const h = size.width / 2;
      p[axis] = d > 0 ? Math.ceil(old + h) - h - 1e-3 : Math.floor(old - h) + h + 1e-3;
      if (collides(world, p, size)) p[axis] = old;
      body.vel[axis] = 0;
    }
  }
  return { stepped };
}

/** 从 (x, z) 这列往下找能站的高度（脚底 y） */
export function standHeight(world, x, z, fromY = 256) {
  for (let y = Math.floor(fromY); y >= 0; y--) {
    if (solidAt(world, x, y, z) && !solidAt(world, x, y + 1, z) && !solidAt(world, x, y + 2, z)) return y + 1;
  }
  return 1;
}
