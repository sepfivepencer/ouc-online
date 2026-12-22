// Web Worker：生成世界（体素化 + 地标）并为每个区块生成近景和远景网格，把 buffer 转交给主线程。
import { buildWorld } from './buildWorld.js';
import { meshChunk } from './mesher.js';
import { downsampleWorld } from './lod.js';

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
    const chunks = [...world.chunks.values()];
    let done = 0, faces = 0;
    // 网格进度大约每 1% 报一次
    const step = Math.max(1, Math.floor(chunks.length / 100));
    self.postMessage({ type: 'progress', id, message: `正在生成网格 0/${chunks.length}`, fraction: 0.3 });
    // 由近到远：先生成地图中心附近的区块
    chunks.sort((a, b) => (a.cx * a.cx + a.cz * a.cz) - (b.cx * b.cx + b.cz * b.cz));
    for (const c of chunks) {
      const near = meshChunk(world, c);
      const lc = lodWorld.chunkAt(c.cx, c.cz);
      const far = lc ? meshChunk(lodWorld, lc, { ao: false }) : { opaque: null, transparent: null, faces: 0 };
      faces += near.faces;
      const transfer = [];
      for (const m of [near.opaque, near.transparent, far.opaque, far.transparent]) {
        if (m) for (const a of Object.values(m)) transfer.push(a.buffer);
      }
      const data = c.data.slice();
      transfer.push(data.buffer);
      self.postMessage({
        type: 'chunk', id, key: `${c.cx},${c.cz}`, cx: c.cx, cz: c.cz, height: c.height, data,
        near: { opaque: near.opaque, transparent: near.transparent },
        far: { opaque: far.opaque, transparent: far.transparent }
      }, transfer);
      if (++done % step === 0 || done === chunks.length) {
        self.postMessage({ type: 'progress', id, message: `正在生成网格 ${done}/${chunks.length}`, fraction: 0.3 + 0.7 * (done / chunks.length) });
      }
    }
    const { world: _w, ...meta } = result;
    self.postMessage({
      type: 'done', id, ...meta,
      stats: { chunks: chunks.length, faces, voxelizeMs: Math.round(t1 - t0), meshMs: Math.round(performance.now() - t1) }
    });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: err.message, stack: err.stack });
  }
};
