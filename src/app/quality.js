// 画质：电脑用固定的高画质；手机和平板用省电的一套，并按实际帧率自动升降清晰度。

export const DESKTOP = {
  maxPixelRatio: 2,
  lodDistance: 200,
  shadowMapSize: 2048,
  shadowRange: 110,
  shadowEvery: 1,
  bloom: true,
  simpleLight: false,
  lamps: 4,
  propRange: 1,
  grassRadius: 30,
  treeRadius: 78,
  particles: 1,
  nightDim: 0.2,
  birds: 42,
  people: 72,
};
export const MOBILE = {
  maxPixelRatio: 1.5,
  lodDistance: 180,
  shadowMapSize: 1024,
  shadowRange: 60,
  shadowEvery: 2,
  bloom: false,
  simpleLight: true,
  lamps: 2,
  propRange: 0.6,
  grassRadius: 18,
  treeRadius: 42,
  particles: 0.5,
  nightDim: 0,
  birds: 16,
  people: 24, // 没有泛光，夜里少压暗一些
};

/** 手机的清晰度档位，从最省到最清楚；一开始用 MOBILE.maxPixelRatio 那一档 */
export const LEVELS = [
  { pixelRatio: 1, shadows: false },
  { pixelRatio: 1, shadows: true },
  { pixelRatio: 1.25, shadows: true },
  { pixelRatio: 1.5, shadows: true },
  { pixelRatio: 2, shadows: true },
];

const WARMUP = 4,
  WINDOW = 2; // 秒
const SLOW = 40,
  SMOOTH = 56; // 帧/秒

/**
 * 按帧率升降档位。纯逻辑，不碰渲染器。
 * - 低于 40 帧就降一档；降了没有变快（例如省电模式锁 30 帧）就退回去，不再折腾
 * - 连续 6 秒接近 60 帧就试着升一档；升完不流畅就退回来，以后不再升
 * @param {{level:number, max:number, onChange:(level:number)=>void}} opts
 */
export function createGovernor({ level, max, onChange }) {
  let warm = WARMUP,
    time = 0,
    frames = 0,
    good = 0;
  let trial = null; // { dir, fps } 刚换过档，等下一个窗口验证
  let canUp = true,
    canDown = true;
  const go = (d, fps) => {
    level += d;
    trial = fps == null ? null : { dir: d, fps };
    good = 0;
    warm = 1;
    onChange(level);
  };
  return {
    get level() {
      return level;
    },
    /** 每帧调用，dt 是真实间隔（秒） */
    sample(dt) {
      if (dt > 0.25) return; // 切到后台再回来，或者正在编译着色器
      if (warm > 0) {
        warm -= dt;
        time = frames = 0;
        return;
      }
      time += dt;
      frames++;
      if (time < WINDOW) return;
      const fps = frames / time;
      time = frames = 0;
      if (trial) {
        const { dir, fps: before } = trial;
        trial = null;
        if (dir < 0 && fps < before * 1.08) {
          canDown = canUp = false;
          go(1);
          return;
        }
        if (dir > 0 && fps < SMOOTH - 4) {
          canUp = false;
          go(-1);
          return;
        }
      }
      good = fps >= SMOOTH ? good + 1 : 0;
      if (fps < SLOW && canDown && level > 0) {
        canUp = false;
        go(-1, fps);
      } else if (good >= 3 && canUp && level < max) go(1, fps);
    },
  };
}
