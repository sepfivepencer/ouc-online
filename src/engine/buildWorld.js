// 完整的世界生成流程：地标准备 -> 清场 -> 体素化 -> 写入地标。Worker 和测试都调用它。
import { voxelizeCampus } from './voxelize.js';
import { makeConfig } from './config.js';
import { createProjection } from '../data/projection.js';
import { prepareLandmark, findClearedBuildings, stampLandmark, loadLandmarkVox } from '../landmarks/place.js';

/**
 * @param {any} campus
 * @param {{config?:object, landmarks?:Array<{entry:object, buffer:ArrayBuffer}>, surroundings?:object, trees?:object|null, keepVolumes?:boolean}} [opts] keepVolumes：保留地标原始体积（细腻画风用）
 */
export function buildWorld(campus, opts = {}) {
  const cfg = makeConfig(opts.config);
  const warnings = [];
  const projection = createProjection(campus.origin);
  const prepared = [],
    volumes = [];
  for (const { entry, buffer } of opts.landmarks || []) {
    if (entry.enabled === false) continue;
    try {
      const { merged, warnings: w } = loadLandmarkVox(entry, buffer);
      warnings.push(...w);
      const lm = prepareLandmark(entry, merged, projection, cfg);
      prepared.push(lm);
      if (opts.keepVolumes)
        volumes.push({
          id: entry.id,
          merged,
          anchor: lm.anchor,
          heading: lm.heading,
          up: entry.offset?.up || 0,
          s: cfg.voxelSize,
        });
    } catch (err) {
      warnings.push(`[地标 ${entry.id}] 加载失败，保留自动生成的建筑：${err.message}`);
    }
  }
  const cleared = findClearedBuildings(campus.buildings, prepared, cfg);
  const result = voxelizeCampus(campus, {
    config: cfg,
    skipBuildings: new Set(cleared.map((c) => c.id)),
    surroundings: opts.surroundings,
    trees: opts.trees,
  });
  for (const lm of prepared) stampLandmark(result.world, lm);
  const landmarks = prepared.map(({ blocks, footprint, ...rest }) => ({ ...rest, blockCount: blocks.v.length }));
  return { ...result, landmarks, cleared, warnings, volumes };
}
