// 室内布局：从世界里现有的外墙推出每层的室内范围，再按建筑用途隔房间、摆家具。纯函数，不改世界。
//
// 做法：每层从包围盒外面往里灌水，灌不到的格子就是室内；离外面 2 格以上的部分挖空，最外一圈留作外墙。
// 所以自动生成的楼和 .vox 地标都能进，形状和窗户位置跟外面看到的完全一致。
import { isSolid, typeName, idx } from '../engine/palette.js';
import { hashString, mulberry32 } from '../engine/rng.js';

export const MAX_LEVELS = 6;
export const MIN_CELLS = 24;

const FLOOR = { wood: idx('wood', 4), tile: idx('paving', 15), court: idx('wood', 4) };
const WALL = idx('wall', 3),
  CEILING = idx('wall', 1),
  STAIR = idx('wood', 5),
  CLEAR_GLASS = idx('glass', 15),
  DOOR = idx('wood', 1);

/** 用途 -> 房间进深、开间、是否大空间、地面 */
const STYLES = {
  teaching: { rooms: true, depth: 9, width: 11, floor: 'tile' },
  dormitory: { rooms: true, depth: 7, width: 5, floor: 'tile' },
  office: { rooms: true, depth: 7, width: 7, floor: 'wood' },
  residential: { rooms: true, depth: 8, width: 8, floor: 'wood' },
  library: { floor: 'wood' },
  canteen: { floor: 'tile' },
  sports: { floor: 'court', tall: true },
  auditorium: { floor: 'wood', tall: true },
  museum: { floor: 'tile' },
  other: { floor: 'wood' },
};

/**
 * @param {import('../engine/world.js').World} world
 * @param {{id:string, name?:string, kind:string, box:{x0:number,z0:number,x1:number,z1:number}, heading?:number, storey?:number}} b
 * @param {{x:number, z:number}} from 玩家站的位置，决定从哪面墙进
 * @returns {null | {levels:Array<object>, edits:Array<[number,number,number,number]>, items:Array<object>, colliders:Set<string>, entry:{x:number,y:number,z:number}, outside:{x:number,z:number}, box:object, kind:string}}
 */
export function planInterior(world, b, from) {
  const st = Math.max(3, Math.min(4, b.storey ?? 4));
  const kind = STYLES[b.kind] ? b.kind : 'other';
  const style = STYLES[kind];
  const X0 = b.box.x0 - 1,
    Z0 = b.box.z0 - 1,
    W = b.box.x1 - b.box.x0 + 3,
    D = b.box.z1 - b.box.z0 + 3;
  const N = W * D;
  const id = (x, z) => (z - Z0) * W + (x - X0);
  const NB = [1, -1, W, -W];
  const blocks = (x, y, z) => isSolid(world.get(x, y, z));

  // ---- 1. 每层的室内范围 ----
  const levels = [];
  for (let L = 0; L < MAX_LEVELS; L++) {
    const floorY = 1 + L * st; // 脚底高度；楼板在 floorY - 1
    const open = new Uint8Array(N); // 1 = 从外面能到
    const stack = [];
    const air = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      const x = X0 + (k % W),
        z = Z0 + Math.floor(k / W);
      air[k] = !blocks(x, floorY, z) || !blocks(x, floorY + 1, z) ? 1 : 0;
    }
    // 宽度不到 5 格的开口（门洞、柱廊）当作封闭，否则水会从大门漏进屋里
    const wide = erode(air, W, D, 2);
    const pass = (k) => wide[k];
    for (let k = 0; k < N; k++) {
      const i = k % W,
        j = Math.floor(k / W);
      if (i === 0 || j === 0 || i === W - 1 || j === D - 1) {
        open[k] = 1;
        stack.push(k);
      }
    }
    while (stack.length) {
      const k = stack.pop(),
        i = k % W;
      for (const d of NB) {
        const n = k + d;
        if (n < 0 || n >= N || open[n] || (d === 1 && i === W - 1) || (d === -1 && i === 0)) continue;
        if (pass(n)) {
          open[n] = 1;
          stack.push(n);
        }
      }
    }
    // 再往回涨 2 格，贴到真正的墙面
    const reach = dilate(open, W, D, 2);
    for (let k = 0; k < N; k++) if (reach[k] && air[k]) open[k] = 1;
    const inner = new Uint8Array(N);
    let count = 0;
    for (let k = 0; k < N; k++) {
      if (open[k]) continue;
      if (NB.some((d) => open[k + d]) || open[k + W + 1] || open[k + W - 1] || open[k - W + 1] || open[k - W - 1])
        continue; // 外墙
      const x = X0 + (k % W),
        z = Z0 + Math.floor(k / W);
      if (world.surfaceY(x, z) < floorY + st - 1) continue; // 头顶没有屋顶
      inner[k] = 1;
      count++;
    }
    if (count < MIN_CELLS) break;
    levels.push({ floorY, inner, open, count });
  }
  if (!levels.length) return null;

  // ---- 2. 只留玩家面前这一片（地标可能包含好几栋楼） ----
  const base = levels[0];
  const comp = new Int32Array(N).fill(-1);
  const sizes = [];
  for (let k = 0; k < N; k++) {
    if (!base.inner[k] || comp[k] >= 0) continue;
    const c = sizes.length;
    let n = 0;
    const q = [k];
    comp[k] = c;
    while (q.length) {
      const a = q.pop();
      n++;
      for (const d of NB)
        if (base.inner[a + d] && comp[a + d] < 0) {
          comp[a + d] = c;
          q.push(a + d);
        }
    }
    sizes.push(n);
  }
  let entryK = -1,
    best = Infinity;
  for (let k = 0; k < N; k++) {
    if (!base.inner[k] || sizes[comp[k]] < MIN_CELLS) continue;
    const d = Math.hypot(X0 + (k % W) + 0.5 - from.x, Z0 + Math.floor(k / W) + 0.5 - from.z);
    if (d < best) {
      best = d;
      entryK = k;
    }
  }
  if (entryK < 0) return null;
  let keep = new Uint8Array(N);
  for (let k = 0; k < N; k++) keep[k] = comp[k] === comp[entryK] ? 1 : 0;
  for (let L = 0; L < levels.length; L++) {
    const lv = levels[L];
    lv.count = 0;
    for (let k = 0; k < N; k++) {
      lv.inner[k] = lv.inner[k] && keep[k] ? 1 : 0;
      lv.count += lv.inner[k];
    }
    if (lv.count < MIN_CELLS) {
      levels.length = L;
      break;
    }
    if (L > 0) keep = lv.inner; // 上层不能比下层大：悬空的部分走不到
  }

  // 礼堂、体育馆是一个高大的空间：不分层，high = 每格向上通高几层
  const high = new Uint8Array(N).fill(1);
  if (style.tall) {
    for (let k = 0; k < N; k++) while (high[k] < levels.length && levels[high[k]].inner[k]) high[k]++;
    levels.length = 1;
  }

  // ---- 3. 楼梯：双跑，奇偶层方向相反 ----
  const ex = X0 + (entryK % W),
    ez = Z0 + Math.floor(entryK / W);
  const entry = { x: ex + 0.5, y: 1, z: ez + 0.5 };
  let stair = null;
  for (let top = levels.length; top > 1 && !stair; top--) {
    stair = findStair(levels.slice(0, top), { X0, Z0, W, D, st, ex, ez });
    if (stair) levels.length = top;
  }
  if (!stair) levels.length = 1;
  // 上层可能分成几座塔楼：只留楼梯到得了的那一片
  if (stair) {
    for (const lv of levels.slice(1)) {
      const seen = new Uint8Array(N),
        q = [id(stair.x, stair.z)];
      seen[q[0]] = 1;
      lv.count = 0;
      while (q.length) {
        const k = q.pop();
        lv.count++;
        for (const d of NB)
          if (lv.inner[k + d] && !seen[k + d]) {
            seen[k + d] = 1;
            q.push(k + d);
          }
      }
      lv.inner = seen;
    }
  }

  // ---- 4. 改方块：挖空、楼板、隔墙、楼梯 ----
  const edits = [];
  const items = [];
  const colliders = new Set();
  const rng = mulberry32(hashString(b.id) ^ 0x1d00);
  const theta = ((b.heading ?? 0) * Math.PI) / 180;
  const cos = Math.cos(theta),
    sin = Math.sin(theta);
  const mx = (b.box.x0 + b.box.x1 + 1) / 2,
    mz = (b.box.z0 + b.box.z1 + 1) / 2;
  const toUV = (x, z) => [(x - mx) * cos + (z - mz) * sin, -(x - mx) * sin + (z - mz) * cos];
  const toXZ = (u, v) => [mx + u * cos - v * sin, mz + u * sin + v * cos];
  const inStair = (x, z, pad = 0) =>
    stair && x >= stair.x - pad && x < stair.x + stair.w + pad && z >= stair.z - pad && z < stair.z + stair.d + pad;

  levels.forEach((lv, L) => {
    const { floorY, inner } = lv;
    let uMin = Infinity,
      uMax = -Infinity,
      vMin = Infinity,
      vMax = -Infinity;
    const cells = [];
    for (let k = 0; k < N; k++) {
      if (!inner[k]) continue;
      const x = X0 + (k % W),
        z = Z0 + Math.floor(k / W);
      const [u, v] = toUV(x + 0.5, z + 0.5);
      cells.push([k, x, z, u, v]);
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    lv.uv = { uMin, uMax, vMin, vMax };
    // 隔墙：走廊沿长边，两侧是房间
    const wall = new Uint8Array(N);
    const lengthwise = uMax - uMin >= vMax - vMin;
    lv.lengthwise = lengthwise;
    const corridor = new Uint8Array(N);
    if (style.rooms) {
      const a0 = lengthwise ? uMin : vMin,
        c0 = lengthwise ? (vMin + vMax) / 2 : (uMin + uMax) / 2;
      const period = style.depth * 2 + 5; // 走廊 3 格 + 两道墙
      for (const [k, x, z, u, v] of cells) {
        const a = lengthwise ? u : v,
          c = lengthwise ? v : u;
        const q = Math.floor(c - c0 + 2.5),
          m = ((q % period) + period) % period; // 0 和 4 是走廊墙
        const cross = Math.floor(a - a0) % 48; // 每 48 米一条横向走廊，把平行的走廊连起来
        if (m >= 1 && m <= 3) {
          corridor[k] = 1;
          continue;
        }
        if (cross >= 21 && cross <= 23) {
          corridor[k] = 1;
          continue;
        }
        if (inStair(x, z, 1)) {
          corridor[k] = 1;
          continue;
        }
        if (
          m === 0 ||
          m === 4 ||
          cross === 20 ||
          cross === 24 ||
          Math.floor(a - a0) % style.width === style.width - 1 ||
          m === 5 + style.depth
        )
          wall[k] = 1;
      }
      connect(wall, inner, corridor, { W, N, NB });
    } else if (!style.tall && lv.count > 300) {
      // 大空间每 9 米一根柱子
      const mod = (t) => ((Math.floor(t) % 9) + 9) % 9;
      for (const [k, x, z, u, v] of cells)
        if (mod(u) === 4 && mod(v) === 4 && !inStair(x, z, 2) && Math.hypot(x - ex, z - ez) > 3) wall[k] = 1;
    }
    lv.wall = wall;

    const floor = FLOOR[style.floor];
    for (const [k, x, z] of cells) {
      edits.push([x, floorY - 1, z, floor]);
      const roofY = world.surfaceY(x, z),
        ceilY = floorY + high[k] * st - 1;
      for (let y = floorY; y < ceilY; y++) edits.push([x, y, z, wall[k] ? WALL : 0]);
      // 顶层上面是屋顶原样；中间层的天花板就是上一层的楼板
      if (L === levels.length - 1 && roofY > ceilY) edits.push([x, ceilY, z, CEILING]);
      // 外墙上的窗和开口都换成透亮玻璃，屋里能看到外面
      for (const d of NB) {
        const n = k + d;
        if (inner[n]) continue;
        const wx = X0 + (n % W),
          wz = Z0 + Math.floor(n / W);
        for (let y = floorY; y < ceilY; y++) {
          const t = typeName(world.get(wx, y, wz));
          if (t === 'window_lit' || t === 'glass' || (y < floorY + st - 1 && !isSolid(world.get(wx, y, wz))))
            edits.push([wx, y, wz, CLEAR_GLASS]);
        }
      }
    }
    lv.cells = cells;
    lv.corridor = corridor;
  });
  // 楼梯最后写，盖过楼板
  if (stair) {
    for (let L = 0; L < levels.length - 1; L++) {
      const y0 = levels[L].floorY,
        laneZ = L % 2 ? 2 : 0;
      for (let i = 0; i < st; i++)
        for (let w = 0; w < 2; w++) {
          const x = stair.x + 1 + (L % 2 ? st - 1 - i : i),
            z = stair.z + laneZ + w;
          for (let y = y0; y <= y0 + i; y++) edits.push([x, y, z, STAIR]);
          for (let y = y0 + i + 1; y < y0 + st + 2; y++) edits.push([x, y, z, 0]); // 梯段上方留空
        }
    }
  }

  // ---- 5. 家具 ----
  levels.forEach((lv, L) =>
    furnish({ lv, L, kind, st, rng, W, N, NB, X0, Z0, toXZ, toUV, theta, inStair, items, colliders, entry, high }),
  );

  // 门：入口那面外墙上开一扇木门（视觉提示，进出按 E）
  let doorK = -1,
    dBest = Infinity;
  for (let k = 0; k < N; k++) {
    if (base.inner[k] || base.open[k]) continue;
    const x = X0 + (k % W),
      z = Z0 + Math.floor(k / W);
    const d = Math.hypot(x - ex, z - ez);
    if (d < dBest && NB.some((q) => base.inner[k + q])) {
      dBest = d;
      doorK = k;
    }
  }
  if (doorK >= 0) {
    const x = X0 + (doorK % W),
      z = Z0 + Math.floor(doorK / W);
    for (let y = 1; y <= 2; y++) edits.push([x, y, z, DOOR]);
    items.push({
      type: 'exitSign',
      x: x + 0.5 + Math.sign(ex - x) * 0.56,
      y: 1 + st - 1.55,
      z: z + 0.5 + Math.sign(ez - z) * 0.56,
      rot: Math.abs(ex - x) > 0 ? Math.PI / 2 : 0,
      level: 0,
    });
  }
  const box = { x0: b.box.x0, z0: b.box.z0, x1: b.box.x1, z1: b.box.z1 };
  return {
    levels: levels.map(({ floorY, count }) => ({ floorY, count })),
    storey: st,
    edits,
    items,
    colliders,
    entry,
    outside: { x: from.x, z: from.z },
    box,
    kind,
    stair,
  };
}

/** 方形腐蚀 / 膨胀（半径 r），边界外按“空”处理 */
function dilate(src, W, D, r) {
  const pass = (a, step, len, count, stride) => {
    const out = new Uint8Array(a.length);
    for (let c = 0; c < count; c++) {
      let next = -1e9;
      for (let i = 0; i < len + r; i++) {
        // 每格看前后 r 格内有没有 1
        if (i < len && a[c * stride + i * step]) next = i;
        const j = i - r;
        if (j >= 0 && next >= j - r) out[c * stride + j * step] = 1;
      }
    }
    return out;
  };
  return pass(pass(src, 1, W, D, W), W, D, W, 1);
}
function erode(src, W, D, r) {
  return dilate(
    src.map((v) => 1 - v),
    W,
    D,
    r,
  ).map((v) => 1 - v);
}

/** 找一块每层都在室内的 (st+2)×4 矩形放楼梯，尽量靠近入口但不挡门 */
function findStair(levels, { X0, Z0, W, D, st, ex, ez }) {
  const w = st + 2,
    d = 4;
  let best = null,
    score = Infinity;
  for (let j = 1; j + d < D; j++)
    for (let i = 1; i + w < W; i++) {
      const cx = X0 + i + w / 2,
        cz = Z0 + j + d / 2;
      const dist = Math.hypot(cx - ex, cz - ez);
      if (dist < 5 || dist >= score) continue;
      let ok = true;
      for (const lv of levels) {
        for (let b = 0; b < d && ok; b++)
          for (let a = 0; a < w; a++)
            if (!lv.inner[(j + b) * W + i + a]) {
              ok = false;
              break;
            }
        if (!ok) break;
      }
      if (ok) {
        best = { x: X0 + i, z: Z0 + j, w, d };
        score = dist;
      }
    }
  return best;
}

/** 给每个封闭的房间开门，直到所有房间连通；优先开向走廊 */
function connect(wall, inner, corridor, { W, N, NB }) {
  const label = new Int32Array(N).fill(-1);
  let count = 0;
  for (let k = 0; k < N; k++) {
    if (!inner[k] || wall[k] || label[k] >= 0) continue;
    const q = [k];
    label[k] = count;
    while (q.length) {
      const a = q.pop();
      for (const d of NB)
        if (inner[a + d] && !wall[a + d] && label[a + d] < 0) {
          label[a + d] = count;
          q.push(a + d);
        }
    }
    count++;
  }
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const candidates = [];
  for (let k = 0; k < N; k++) {
    if (!wall[k]) continue;
    for (const d of [1, W]) {
      const a = k - d,
        b = k + d;
      if (!inner[a] || !inner[b] || wall[a] || wall[b]) continue;
      candidates.push([corridor[a] !== corridor[b] ? 0 : 1, k, a, b]);
    }
  }
  // 门开在房间靠中间的位置更自然：同一优先级里按哈希打散
  candidates.sort((p, q) => p[0] - q[0] || ((p[1] * 7919) % 1009) - ((q[1] * 7919) % 1009));
  for (const [, k, a, b] of candidates) {
    const ra = find(label[a]),
      rb = find(label[b]);
    if (ra === rb) continue;
    parent[ra] = rb;
    wall[k] = 0;
  }
}

/** 按用途摆家具。(u, v) 是建筑自己的坐标系，家具跟着建筑朝向转 */
function furnish(ctx) {
  const { lv, L, kind, st, rng, W, N, NB, X0, Z0, toXZ, toUV, theta, inStair, items, colliders, entry, high } = ctx;
  const { inner, wall, corridor, cells, floorY, uv } = lv;
  const used = new Uint8Array(N);
  const keyOf = (x, z) => (Math.floor(z) - Z0) * W + (Math.floor(x) - X0);
  // 门口两格内不放东西
  for (const [k, x, z] of cells) {
    if (wall[k]) continue;
    if (Math.hypot(x + 0.5 - entry.x, z + 0.5 - entry.z) < 3 && L === 0) used[k] = 1;
    if (inStair(x, z, 1)) used[k] = 1;
    let walls = 0;
    for (const d of [1, W]) if ((wall[k + d] || !inner[k + d]) && (wall[k - d] || !inner[k - d])) walls++;
    if (walls) {
      used[k] = 1;
      for (const d of NB) used[k + d] = 1;
    } // 门洞
  }
  const baseRot = -theta;
  /** w、d 是在 (u, v) 方向的尺寸；h 是碰撞高度（格），0 = 不挡路 */
  const put = (type, u, v, { w = 1, d = 1, h = 1, rot = 0, y = 0, room = -1, labels } = {}) => {
    const hit = [];
    for (let a = -w / 2 + 0.25; a < w / 2; a += 0.5)
      for (let c = -d / 2 + 0.25; c < d / 2; c += 0.5) {
        const [x, z] = toXZ(u + a, v + c),
          k = keyOf(x, z);
        if (k < 0 || k >= N || !inner[k] || wall[k] || used[k] || (labels && labels[k] !== room)) return false;
        hit.push(k);
      }
    const [x, z] = toXZ(u, v);
    for (const k of hit) {
      used[k] = 1;
      for (let q = 0; q < h; q++) colliders.add(`${X0 + (k % W)},${floorY + q},${Z0 + Math.floor(k / W)}`);
    }
    items.push({ type, x, y: floorY + y, z, rot: baseRot + rot, level: L });
    return true;
  };
  const free = (type, u, v, y, rot = 0) => {
    // 吊灯之类：只要求在室内；y 省略时贴着天花板
    const [x, z] = toXZ(u, v),
      k = keyOf(x, z);
    if (k >= 0 && k < N && inner[k] && !wall[k] && !inStair(Math.floor(x), Math.floor(z)))
      items.push({ type, x, y: floorY + (y ?? high[k] * st - 1.12), z, rot: baseRot + rot, level: L });
  };
  const { uMin, uMax, vMin, vMax } = uv;
  const each = (du, dv, fn, u0 = uMin + 1, v0 = vMin + 1) => {
    for (let v = v0; v <= vMax; v += dv) for (let u = u0; u <= uMax; u += du) fn(u, v);
  };

  // 天花板灯
  each(5, 5, (u, v) => free('ceilingLamp', u + 1, v + 1));

  if (STYLES[kind].rooms) {
    // 逐个房间
    const label = new Int32Array(N).fill(-1);
    let n = 0;
    for (const [k] of cells) {
      if (wall[k] || corridor[k] || label[k] >= 0) continue;
      const room = n++,
        list = [k];
      label[k] = room;
      for (let i = 0; i < list.length; i++)
        for (const d of NB) {
          const q = list[i] + d;
          if (inner[q] && !wall[q] && !corridor[q] && label[q] < 0) {
            label[q] = room;
            list.push(q);
          }
        }
      let a0 = Infinity,
        a1 = -Infinity,
        b0 = Infinity,
        b1 = -Infinity;
      for (const q of list) {
        const [u, v] = toUV(X0 + (q % W) + 0.5, Z0 + Math.floor(q / W) + 0.5);
        a0 = Math.min(a0, u);
        a1 = Math.max(a1, u);
        b0 = Math.min(b0, v);
        b1 = Math.max(b1, v);
      }
      if (list.length >= 8)
        furnishRoom(kind, {
          a0,
          a1,
          b0,
          b1,
          area: list.length,
          rng,
          put: (t, u, v, o = {}) => put(t, u, v, { ...o, room, labels: label }),
          free,
          inRoom: (u, v) => {
            const [x, z] = toXZ(u, v),
              q = keyOf(x, z);
            return q >= 0 && q < N && label[q] === room;
          },
        });
    }
    // 走廊里的盆栽和长凳
    for (const [k, , , u, v] of cells)
      if (corridor[k] && rng() < 0.012) put(rng() < 0.6 ? 'plant' : 'stool', u, v, { h: 1 });
    return;
  }

  if (kind === 'library') {
    // 一半书架、一半阅览桌，沿长边分区
    for (let u = uMin + 2; u <= uMax - 1; u += 4)
      for (let v = vMin + 2; v <= vMax - 1; v += 3) {
        const zone = Math.floor((u - uMin) / 16) + Math.floor((v - vMin) / 18) + L;
        if (zone % 2) put('bookshelf', u, v, { w: 3, d: 1, h: 2 });
        else put('readTable', u, v, { w: 3, d: 2, h: 1 });
      }
    if (L === 0)
      put('reception', toUV(entry.x, entry.z)[0] + 6, toUV(entry.x, entry.z)[1], { w: 1, d: 3 }) ||
        put('reception', toUV(entry.x, entry.z)[0] - 6, toUV(entry.x, entry.z)[1], { w: 1, d: 3 });
  } else if (kind === 'canteen') {
    for (let u = uMin + 1.5; u <= uMax - 1; u += 3) put('counter', u, vMin + 1.5, { w: 3, d: 1, h: 1 });
    for (let u = uMin + 2; u <= uMax - 1; u += 4)
      for (let v = vMin + 5; v <= vMax - 1; v += 3) put('diningTable', u, v, { w: 2, d: 2, h: 1 });
  } else if (kind === 'sports') {
    const cu = (uMin + uMax) / 2,
      cv = (vMin + vMax) / 2;
    const along = uMax - uMin > vMax - vMin;
    for (const s of [-1, 1]) {
      const r = Math.min(13, (along ? uMax - uMin : vMax - vMin) / 2 - 1.5);
      put('hoop', along ? cu + s * r : cu, along ? cv : cv + s * r, {
        h: 2,
        rot: along ? (s > 0 ? -Math.PI / 2 : Math.PI / 2) : s > 0 ? Math.PI : 0,
      });
    }
    for (let u = uMin + 2; u <= uMax - 2; u += 3) put('stool', u, vMin + 1, { w: 2, h: 1 });
  } else if (kind === 'auditorium') {
    // 讲台在 -v 一端，座位朝向它
    const cu = (uMin + uMax) / 2;
    for (let u = uMin + 3; u <= uMax - 3; u += 3) put('stage', u, vMin + 2.5, { w: 3, d: 3, h: 0 });
    put('lectern', cu, vMin + 5.5, { h: 1 });
    for (let v = vMin + 9; v <= vMax - 2; v += 2)
      for (let u = uMin + 1.5; u <= uMax - 1; u += 1)
        if (Math.abs(u - cu) > 1.2) put('seat', u, v, { h: 1, rot: Math.PI });
  } else {
    // 展厅 / 门厅：展台、长凳、盆栽
    each(6, 6, (u, v) => {
      const r = rng();
      put(
        kind === 'museum' ? (r < 0.6 ? 'exhibit' : 'stool') : r < 0.35 ? 'sofa' : r < 0.6 ? 'plant' : 'stool',
        u + 2,
        v + 2,
        { w: 2, h: 1 },
      );
    });
  }
  each(9, 9, (u, v) => {
    if (rng() < 0.3) put('plant', u, v, { h: 1 });
  });
}

function furnishRoom(kind, r) {
  const { a0, a1, b0, b1, area, put, free, rng, inRoom } = r;
  const cu = (a0 + a1) / 2,
    cv = (b0 + b1) / 2;
  if (kind === 'teaching') {
    if (area < 30) {
      put('officeDesk', cu, cv, { w: 2, d: 1 });
      put('plant', a0, b0);
      return;
    }
    // 黑板在 -u 墙上，课桌一排排朝向它
    // 斜着的楼墙面有锯齿，黑板往里挪到整块都在屋里为止
    for (let u = a0 - 0.4; u < a0 + 2; u += 0.2) {
      if (![-2, -1, 0, 1, 2].every((dv) => inRoom(u, cv + dv))) continue;
      free('blackboard', u, cv, 0.75, Math.PI / 2);
      break;
    }
    put('lectern', a0 + 1.6, cv + 1.6, { h: 1, rot: Math.PI / 2 });
    for (let u = a0 + 3.5; u <= a1; u += 2)
      for (let v = b0 + 0.6; v <= b1; v += 2) put('desk', u, v, { h: 1, rot: -Math.PI / 2 });
  } else if (kind === 'dormitory') {
    // 上床下桌靠两侧墙
    for (const [u, rot] of [
      [a0 + 0.2, Math.PI / 2],
      [a1 - 0.2, -Math.PI / 2],
    ])
      for (let v = b0 + 1; v <= b1 - 0.5; v += 2.15) put('bunk', u, v, { w: 1, d: 2, h: 2, rot });
  } else if (kind === 'residential') {
    put('sofa', cu, b0 + 0.6, { w: 2 });
    put('diningTable', cu, cv + 0.5, { w: 2, d: 2 });
    put('wardrobe', a0, b1, { h: 2 });
    put('plant', a1, b1);
  } else {
    for (let v = b0 + 1; v <= b1 - 0.5; v += 3)
      for (let u = a0 + 1; u <= a1 - 0.5; u += 3) put('officeDesk', u, v, { w: 2, rot: rng() < 0.5 ? 0 : Math.PI });
    put('wardrobe', a0, b1, { h: 2 });
    put('plant', a1, b0);
  }
}
