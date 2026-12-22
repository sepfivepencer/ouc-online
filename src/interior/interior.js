// 进楼 / 出楼：按 plan.js 的结果临时改方块、重做受影响区块的网格、摆家具；出楼时全部还原。
import { planInterior } from './plan.js';
import { furnitureModels } from './furniture.js';
import { PropField } from '../engine/props.js';
import { meshChunk } from '../engine/mesher.js';
import { idx } from '../engine/palette.js';
import { rasterMask } from '../engine/raster.js';

const SOLID = idx('wood', 0);

/** 带家具碰撞的世界视图：给角色物理用，不影响画面 */
export function withColliders(world, colliders) {
  return { get: (x, y, z) => world.get(x, y, z) || (colliders.has(`${x},${y},${z}`) ? SOLID : 0) };
}

/** 应用一批方块修改，返回涉及的区块（含边界相邻区块）和还原用的备份 */
export function applyEdits(world, edits) {
  const S = world.chunkSize;
  const backup = new Map(),
    dirty = new Set();
  for (const [x, y, z, v] of edits) {
    if (world.get(x, y, z) === v) continue;
    const cx = Math.floor(x / S),
      cz = Math.floor(z / S);
    const c = world.chunkAt(cx, cz);
    if (!c) continue;
    if (!backup.has(c)) backup.set(c, { data: c.data.slice(), height: c.height });
    world.set(x, y, z, v);
    dirty.add(`${cx},${cz}`);
    const lx = x - cx * S,
      lz = z - cz * S;
    if (lx === 0) dirty.add(`${cx - 1},${cz}`);
    if (lx === S - 1) dirty.add(`${cx + 1},${cz}`);
    if (lz === 0) dirty.add(`${cx},${cz - 1}`);
    if (lz === S - 1) dirty.add(`${cx},${cz + 1}`);
  }
  return {
    dirty,
    restore() {
      for (const [c, b] of backup) {
        c.data = b.data;
        c.height = b.height;
        c.version++;
      }
    },
  };
}

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

/** 判断某一列方块属不属于这栋楼（地标看模型占地，普通楼看轮廓） */
function columnsOf(view, b) {
  const s = view.config.voxelSize;
  const bd = view.campus.buildings.find((x) => x.id === b.id);
  if (!bd || view.result.landmarks.some((l) => l.id === b.id)) return () => true;
  const m = rasterMask([bd.footprint, ...(bd.holes || [])], s);
  return (x, z) => {
    const i = x - m.x0,
      j = z - m.z0;
    return i >= 0 && j >= 0 && i < m.w && j < m.h && m.mask[j * m.w + i] === 1;
  };
}

export function createInterior(view) {
  const field = new PropField(
    view.scene,
    Object.fromEntries(
      Object.entries(furnitureModels()).map(([k, m]) => [k, { ...m, material: view.materials.indoor }]),
    ),
  );
  let current = null;
  let busy = false;

  return {
    get current() {
      return current;
    },
    get busy() {
      return busy;
    },
    /**
     * @param {object} b planInterior 的建筑参数 @param {{x:number,z:number}} from 玩家位置
     * @returns {Promise<object|null>} 布局；进不去返回 null
     */
    async enter(b, from) {
      if (current || busy) return null;
      busy = true;
      try {
        const world = view.world;
        const plan = planInterior(world, b, from);
        if (!plan) return null;
        const patch = applyEdits(world, plan.edits);
        if (view.model) {
          // 细腻画风：整栋换成室内布局的磨圆方块
          const undo = view.model.enter(b.id, world, b.box, columnsOf(view, b));
          field.setItems(plan.items);
          current = {
            ...plan,
            name: b.name,
            world: withColliders(world, plan.colliders),
            undo() {
              undo();
              patch.restore();
              field.clear();
            },
          };
          view.heightMap.invalidate();
          view.env.setIndoor(true);
          return current;
        }
        const meshes = [];
        for (const key of patch.dirty) {
          const [cx, cz] = key.split(',').map(Number);
          const c = world.chunkAt(cx, cz);
          if (!c) continue;
          meshes.push([key, meshChunk(world, c)]);
          await nextFrame(); // 一次一个区块，界面不卡住
        }
        if (view.world !== world) return null; // 期间换了学校
        const swaps = meshes.map(([key, m]) => view.chunks.swapNear(key, m));
        field.setItems(plan.items);
        current = {
          ...plan,
          name: b.name,
          world: withColliders(world, plan.colliders),
          undo() {
            patch.restore();
            for (const s of swaps) s();
            field.clear();
          },
        };
        view.heightMap.invalidate();
        view.env.setIndoor(true);
        return current;
      } finally {
        busy = false;
      }
    },
    leave() {
      if (!current) return null;
      const c = current;
      current = null;
      c.undo();
      view.heightMap.invalidate();
      view.env.setIndoor(false);
      return c;
    },
    update(focus) {
      if (current) field.update(focus);
    },
    dispose() {
      this.leave();
      field.dispose();
    },
  };
}
