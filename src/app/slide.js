// 简易滑铲：奔跑时按 C，朝当前方向滑出去，先快后慢。只算速度和方向，不碰碰撞盒。
export const SLIDE = {
  minSpeed: 6.5, // 跑到这个速度才能滑（走路不行）
  boost: 1.15, // 起步瞬间比奔跑快一点
  end: 5, // 滑到最后的速度
  time: 0.9, // 秒
  cooldown: 0.35, // 两次之间的间隔
  steer: 1.3, // 滑行中最多每秒转多少弧度
};

export function createSlide() {
  let t = 0,
    v0 = 0,
    dir = 0,
    wait = 0,
    active = false;
  const stop = () => {
    if (active) {
      active = false;
      wait = SLIDE.cooldown;
    }
  };
  return {
    get active() {
      return active;
    },
    /** 滑行方向（弧度，和角色 yaw 一致） */
    get dir() {
      return dir;
    },
    stop,
    /** 速度够、冷却好了就开始滑 */
    start(speed, heading) {
      if (active || wait > 0 || speed < SLIDE.minSpeed) return false;
      active = true;
      t = 0;
      v0 = speed * SLIDE.boost;
      dir = heading;
      return true;
    },
    /** 推进一帧，返回这一帧的速度；want 是玩家按的方向，没按就是 null */
    update(dt, want = null) {
      if (!active) {
        wait = Math.max(0, wait - dt);
        return 0;
      }
      t += dt;
      if (t >= SLIDE.time) {
        stop();
        return SLIDE.end;
      }
      if (want != null) {
        const d = Math.atan2(Math.sin(want - dir), Math.cos(want - dir)),
          max = SLIDE.steer * dt;
        dir += Math.min(max, Math.max(-max, d));
      }
      return v0 + (SLIDE.end - v0) * (t / SLIDE.time) ** 1.6;
    },
  };
}
