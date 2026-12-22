// 引擎配置。1 个方块 = voxelSize 米（默认 1，可配置）。
export const DEFAULT_CONFIG = Object.freeze({
  voxelSize: 1,          // 米 / 方块
  chunkSize: 32,         // 区块边长（x、z 方向）
  storeyMin: 3,          // 每层最少格数
  storeyMax: 4,          // 每层最多格数
  maxRoofRise: 6,        // 坡屋顶最大高度（格）
  treeDensity: { forest: 1 / 30, garden: 1 / 90, grass: 1 / 260 }, // 每平方米棵数
  streetTreeGap: 9,      // 行道树间距（米）
  scatterDensity: 1 / 520, // 校园空地上零散的树（每平方米棵数）
  bridges: false,        // 路跨过水面时铺桥面（细腻画风打开；方块画风里路遇水断开）
  landmarkOverlap: 0.3   // 地标清场阈值：自动建筑被覆盖超过这个比例就删除
});

export function makeConfig(overrides = {}) {
  return { ...DEFAULT_CONFIG, ...overrides };
}
