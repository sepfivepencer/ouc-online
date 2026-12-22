// 从分享链接打开时，朋友的角色站在校园里等你。只有一个静止的人物，不联网。
import { createCharacter, animateCharacter } from './character/model.js';
import { findSpawn, startPoint, toWorld } from './spawn.js';
import { collides, standHeight } from '../engine/physics.js';

/** 你出现在朋友面前几米；依次试的方向（弧度，0 = 正前方），略偏一点，自己的背影才不会挡住朋友 */
const DISTANCE = 3;
const ANGLES = [0.5, -0.5, 1.1, -1.1, 0, 1.8, -1.8, Math.PI];

/** 地面高度；这里站不了人（楼里、水里、树干上）时返回 null */
function groundAt(world, x, z) {
  const y = standHeight(world, x, z, 2);
  return world.get(Math.floor(x), 0, Math.floor(z)) && !collides(world, { x, y, z }) ? y : null;
}

/** 朋友站的位置。链接里没写、被改过或校园数据变了，就换到附近能站的地方 */
export function guestSpot(view, place) {
  const {
    world,
    result: { bounds: b },
  } = view;
  const at = place && toWorld(view, place);
  if (!at || at.x < b.x0 || at.x > b.x1 || at.z < b.z0 || at.z > b.z1) return startPoint(view);
  return groundAt(world, at.x, at.z) == null ? { ...at, ...findSpawn(world, at.x, at.z) } : at;
}

/** 你出现的位置：朋友面前，面对着朋友 */
export function meetingPoint(world, { x, z, yaw }) {
  const facing = (p) => ({ ...p, yaw: Math.atan2(x - p.x, z - p.z) });
  for (const a of ANGLES) {
    const p = { x: x + Math.sin(yaw + a) * DISTANCE, z: z + Math.cos(yaw + a) * DISTANCE };
    if (groundAt(world, p.x, p.z) != null) return facing(p);
  }
  return facing(findSpawn(world, x, z, 20));
}

/** @param {{avatar:object, place:object|null}} shared readShareLink 的结果 */
export function createGuest(view, { avatar, place }) {
  const { scene, world } = view;
  const spot = guestSpot(view, place);
  const ch = createCharacter(avatar),
    y = standHeight(world, spot.x, spot.z, 2);
  ch.root.position.set(spot.x, y, spot.z);
  ch.root.rotation.y = spot.yaw;
  scene.add(ch.root);
  let time = 0;
  return {
    meeting: meetingPoint(world, spot),
    /** 头顶的名牌；labels 会再抬高 2.5 */
    label: { name: '👋 朋友的角色', x: spot.x, z: spot.z, top: y - 0.4 },
    update(dt) {
      time += dt;
      animateCharacter(ch, { speed: 0, onGround: true, time }, dt);
    },
    dispose() {
      scene.remove(ch.root);
      ch.dispose();
    },
  };
}
