// Web Worker：生成世界（体素化 + 地标）和远景网格，把 buffer 转交给主线程。近景由主线程按需现做（chunkMeshes.js）。
import { buildWorld } from './buildWorld.js';
import { meshChunk } from './mesher.js';
import { downsampleWorld, mergeRegion, REGION } from './lod.js';
import { buildSmooth } from '../smooth/build.js';
import { buildDistrict } from './district.js';
import { hashString } from './rng.js';

self.onmessage = (e) => {
  const { type, id, campus, landmarks, config, surroundings, district, trees, style } = e.data;
  if (type !== 'build') return;
  try {
    const t0 = performance.now();
    self.postMessage({ type: 'progress', id, message: '正在体素化…', fraction: 0 });
    if (style === 'smooth') {
      smoothJob(id, { campus, landmarks, config, surroundings, district, trees }, t0);
      return;
    }
    const result = buildWorld(campus, { landmarks, config, surroundings, trees });
    const { world } = result;
    const lodWorld = downsampleWorld(world, 2);
    const t1 = performance.now();
    const total = world.chunks.size;
    const regions = new Map();
    for (const c of world.chunks.values()) {
      const rx = Math.floor(c.cx / REGION),
        rz = Math.floor(c.cz / REGION),
        k = `${rx},${rz}`;
      if (!regions.has(k)) regions.set(k, { rx, rz, chunks: [] });
      regions.get(k).chunks.push(c);
    }
    let done = 0,
      faces = 0;
    self.postMessage({ type: 'progress', id, message: `正在生成网格 0/${total}`, fraction: 0.6 });
    // 由近到远：先生成地图中心附近的
    const near = (r) => (r.rx + 0.5) ** 2 + (r.rz + 0.5) ** 2;
    for (const { rx, rz, chunks } of [...regions.values()].sort((a, b) => near(a) - near(b))) {
      chunks.sort((a, b) => a.cz - b.cz || a.cx - b.cx);
      const parts = [],
        sent = [],
        transfer = [];
      for (const c of chunks) {
        const key = `${c.cx},${c.cz}`;
        const lc = lodWorld.chunkAt(c.cx, c.cz);
        if (lc) {
          const mesh = meshChunk(lodWorld, lc, { ao: false });
          faces += mesh.faces;
          parts.push({ key, cx: c.cx, cz: c.cz, mesh });
        }
        // 降采样已经做完，原始方块数据直接转交，不用再复制一份
        sent.push({ key, cx: c.cx, cz: c.cz, height: c.height, data: c.data });
        transfer.push(c.data.buffer);
      }
      const far = mergeRegion(parts, rx, rz, lodWorld.chunkSize);
      for (const m of [far.opaque, far.transparent])
        if (m) for (const a of Object.values(m)) if (a.buffer) transfer.push(a.buffer);
      const S = world.chunkSize * REGION;
      self.postMessage({ type: 'region', id, x: rx * S, z: rz * S, chunks: sent, far }, transfer);
      done += chunks.length;
      self.postMessage({
        type: 'progress',
        id,
        message: `正在生成网格 ${done}/${total}`,
        fraction: 0.6 + 0.4 * (done / total),
      });
    }
    const { world: _w, trees: _t, volumes: _v, ...meta } = result;
    const outer = buildDistrict(district, {
      surroundings,
      bounds: result.bounds,
      config: result.config,
      seed: hashString(campus.id),
      smooth: false,
    });
    self.postMessage(
      {
        type: 'done',
        id,
        ...meta,
        district: outer,
        stats: { chunks: total, faces, voxelizeMs: Math.round(t1 - t0), meshMs: Math.round(performance.now() - t1) },
      },
      buffersIn(outer),
    );
  } catch (err) {
    self.postMessage({ type: 'error', id, message: err.message, stack: err.stack });
  }
};

/** 细腻画风：不做方块网格，只发方块数据（碰撞、室内、小地图要用）和平滑模型 */
function smoothJob(id, { campus, landmarks, config, surroundings, district, trees }, t0) {
  const result = buildWorld(campus, {
    landmarks,
    config: { ...config, bridges: true },
    surroundings,
    trees,
    keepVolumes: true,
  });
  const { world, trees: _t, volumes: _v, ...meta } = result;
  const t1 = performance.now();
  self.postMessage({ type: 'progress', id, message: '正在搭建建筑…', fraction: 0.4 });
  const model = buildSmooth(campus, result, {
    surroundings,
    onProgress: (f) => self.postMessage({ type: 'progress', id, message: '正在搭建建筑…', fraction: 0.4 + f * 0.55 }),
  });
  const chunks = [...world.chunks.values()].map((c) => ({
    key: `${c.cx},${c.cz}`,
    cx: c.cx,
    cz: c.cz,
    height: c.height,
    data: c.data,
  }));
  self.postMessage(
    { type: 'region', id, chunks },
    chunks.map((c) => c.data.buffer),
  );
  const outer = buildDistrict(district, {
    surroundings,
    bounds: result.bounds,
    config: result.config,
    seed: hashString(campus.id),
    smooth: true,
  });
  self.postMessage(
    {
      type: 'done',
      id,
      ...meta,
      model,
      district: outer,
      stats: {
        chunks: chunks.length,
        faces: 0,
        voxelizeMs: Math.round(t1 - t0),
        meshMs: Math.round(performance.now() - t1),
      },
    },
    buffersIn([model, outer]),
  );
}

/** 对象里所有类型化数组的 buffer，转交给主线程时不用复制 */
function buffersIn(root) {
  const found = new Set();
  const visit = (o) => {
    if (ArrayBuffer.isView(o)) found.add(o.buffer);
    else if (o && typeof o === 'object') for (const v of Object.values(o)) visit(v);
  };
  visit(root);
  return [...found];
}
