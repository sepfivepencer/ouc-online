// Web Worker：生成世界（体素化 + 地标）和远景网格，把 buffer 转交给主线程。近景由主线程按需现做（chunkMeshes.js）。
import { buildWorld } from './buildWorld.js';
import { meshChunk } from './mesher.js';
import { downsampleWorld, mergeRegion, REGION } from './lod.js';

self.onmessage = (e) => {
  const { type, id, campus, landmarks, config, surroundings } = e.data;
  if (type !== 'build') return;
  try {
    const t0 = performance.now();
    self.postMessage({ type: 'progress', id, message: '正在体素化…', fraction: 0 });
    const result = buildWorld(campus, { landmarks, config, surroundings });
    const { world } = result;
    const lodWorld = downsampleWorld(world, 2);
    const t1 = performance.now();
    const total = world.chunks.size;
    const regions = new Map();
    for (const c of world.chunks.values()) {
      const rx = Math.floor(c.cx / REGION), rz = Math.floor(c.cz / REGION), k = `${rx},${rz}`;
      if (!regions.has(k)) regions.set(k, { rx, rz, chunks: [] });
      regions.get(k).chunks.push(c);
    }
    let done = 0, faces = 0;
    self.postMessage({ type: 'progress', id, message: `正在生成网格 0/${total}`, fraction: 0.6 });
    // 由近到远：先生成地图中心附近的
    const near = (r) => (r.rx + 0.5) ** 2 + (r.rz + 0.5) ** 2;
    for (const { rx, rz, chunks } of [...regions.values()].sort((a, b) => near(a) - near(b))) {
      chunks.sort((a, b) => a.cz - b.cz || a.cx - b.cx);
      const parts = [], sent = [], transfer = [];
      for (const c of chunks) {
        const key = `${c.cx},${c.cz}`;
        const lc = lodWorld.chunkAt(c.cx, c.cz);
        if (lc) { const mesh = meshChunk(lodWorld, lc, { ao: false }); faces += mesh.faces; parts.push({ key, cx: c.cx, cz: c.cz, mesh }); }
        // 降采样已经做完，原始方块数据直接转交，不用再复制一份
        sent.push({ key, cx: c.cx, cz: c.cz, height: c.height, data: c.data });
        transfer.push(c.data.buffer);
      }
      const far = mergeRegion(parts, rx, rz, lodWorld.chunkSize);
      for (const m of [far.opaque, far.transparent]) if (m) for (const a of Object.values(m)) if (a.buffer) transfer.push(a.buffer);
      const S = world.chunkSize * REGION;
      self.postMessage({ type: 'region', id, x: rx * S, z: rz * S, chunks: sent, far }, transfer);
      done += chunks.length;
      self.postMessage({ type: 'progress', id, message: `正在生成网格 ${done}/${total}`, fraction: 0.6 + 0.4 * (done / total) });
    }
    const { world: _w, ...meta } = result;
    self.postMessage({
      type: 'done', id, ...meta,
      stats: { chunks: total, faces, voxelizeMs: Math.round(t1 - t0), meshMs: Math.round(performance.now() - t1) }
    });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: err.message, stack: err.stack });
  }
};
