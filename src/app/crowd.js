// 同一所学校里的其他人：谁在、长什么样、走到哪里了。只管数据，不碰画面；画出来在 crowdView.js。
// 位置每 0.25 秒才来一次，直接用会一跳一跳的，所以晚一点点播放，在前后两次之间补出平滑的动作。
import { decodeAvatar } from './character/avatar.js';

/** 每隔多久（毫秒）报告一次自己的位置。再快一点更准，但是免费额度用得更快 */
export const SEND_MS = 250;
/** 别人的动作晚多久（毫秒）播放。比 SEND_MS 长一点，网络稍慢时也不会停顿 */
export const DELAY = 350;
/** 两次之间走了这么远（米），就是传送，直接出现在新的地方 */
const TELEPORT = 20;
/** 最多攒多少次没播放的位置：网页切到后台时不播放，但还在收 */
const MAX_WAITING = 20;

/**
 * 一个人的位置和动作。x、y、z 是方块坐标，yaw 是朝向（弧度）
 * @typedef {{x:number, y:number, z:number, yaw:number, air:boolean, sliding:boolean}} Pose
 */

/**
 * 发给房间的写法：5 个整数，尽量短。用经纬度而不是方块坐标：两个人的校园数据可能不是同一天下载的，中心点会差一点
 * @param {{lat:number, lon:number, facing:number}} place spawn.js 里 toPlace 的结果 @param {Pose} pose
 */
export const toWire = ({ lat, lon, facing }, { y, air, sliding }) => [
  Math.round(lat * 1e7),
  Math.round(lon * 1e7),
  Math.round(y * 100),
  Math.round(facing) % 360,
  (air ? 1 : 0) + (sliding ? 2 : 0),
];
export const fromWire = ([lat, lon, y, facing, flags]) => ({
  place: { lat: lat / 1e7, lon: lon / 1e7, facing },
  y: y / 100,
  air: Boolean(flags & 1),
  sliding: Boolean(flags & 2),
});

/** 一个人走过的路 @param {Pose} first */
export function createTrack(first, now) {
  let points = [{ ...first, t: now }];
  return {
    /** @param {Pose} pose */
    push(pose, now) {
      const last = points.at(-1);
      if (Math.hypot(pose.x - last.x, pose.z - last.z) > TELEPORT) {
        points = [{ ...pose, t: now }];
        return;
      }
      // 站着不动时不会报告。重新走起来，要从刚才才开始走，不然会从很久以前慢慢飘过去
      if (now - last.t > SEND_MS * 2) points.push({ ...last, t: now - SEND_MS });
      points.push({ ...pose, t: now });
      if (points.length > MAX_WAITING) points.shift();
    },
    /** 现在该画在哪里 @returns {Pose & {speed:number}} speed 是每秒多少米 */
    at(now) {
      const t = now - DELAY;
      while (points.length > 1 && points[1].t <= t) points.shift();
      const [a, b] = points;
      if (!b || t <= a.t) return { ...a, speed: 0 };
      const k = (t - a.t) / (b.t - a.t);
      const mix = (key) => a[key] + (b[key] - a[key]) * k;
      const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)); // 从近的一边转过去
      return {
        x: mix('x'),
        y: mix('y'),
        z: mix('z'),
        yaw: a.yaw + turn * k,
        air: b.air,
        sliding: b.sliding,
        speed: (Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t)) * 1000,
      };
    },
  };
}

/**
 * 房间里的其他人。把房间发来的 crowd 消息交给 receive。
 * @typedef {{key:string, id?:string, name?:string, avatar:object, track:ReturnType<typeof createTrack>|null}} Person
 *   没登录或没起昵称的没有 id 和 name；track 是 null 表示现在看不见，例如进楼了
 * @param {(at:number[])=>Pose} toPose 把房间里的写法换成方块坐标
 */
export function createCrowd(toPose) {
  /** @type {Map<string, Person>} */
  const people = new Map();
  let myId = null;
  const moved = (track, at, now) => {
    if (!at) return null;
    const pose = toPose(at);
    if (!track) return createTrack(pose, now);
    track.push(pose, now);
    return track;
  };
  function appear({ key, id, name, avatar, at }, now) {
    const looks = decodeAvatar(avatar);
    // 自己开着的另一个网页不算
    if (!looks || (id && id === myId)) return;
    people.set(key, { key, id, name, avatar: looks, track: moved(people.get(key)?.track ?? null, at, now) });
  }
  const handlers = {
    // 旧版的房间没有 others
    hello({ me, others = [] }, now) {
      people.clear();
      myId = me?.id ?? null;
      for (const p of others) appear(p, now);
    },
    appear,
    move({ key, at }, now) {
      const p = people.get(key);
      if (p) p.track = moved(p.track, at, now);
    },
    left: ({ key }) => people.delete(key),
    lost: () => people.clear(),
  };
  return {
    people,
    receive(msg, now = performance.now()) {
      handlers[msg.type](msg, now);
    },
  };
}
