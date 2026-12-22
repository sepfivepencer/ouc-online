// 玩家：键盘移动 + 重力/碰撞/上台阶 + 程序动画。镜头由 thirdPersonCamera 控制。
import * as THREE from 'three';
import { stepBody, collides, standHeight } from '../engine/physics.js';
import { createCharacter, animateCharacter } from './character/model.js';
import { textureFromPixels } from './character/skins.js';

const WALK = 4.3, RUN = 8.5, JUMP = 8.6;

export function createPlayer(scene, skin) {
  const object = new THREE.Group();
  object.name = 'player';
  let ch = createCharacter(textureFromPixels(skin.pixels), skin.slim);
  object.add(ch.root);
  scene.add(object);

  const body = { pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: false };
  const keys = new Set();
  let yaw = 0; // 角色朝向（弧度，0 = 朝 +z/南）
  let time = 0;
  let world = null, indoors = false;
  let enabled = true;
  let jumpBuffer = 0;

  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const k = e.code;
    if (e.type === 'keydown') keys.add(k); else keys.delete(k);
    if (k === 'Space' && e.type === 'keydown' && !e.repeat) jumpBuffer = 0.2; // 按得很快也不会丢
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(k) && e.type === 'keydown') e.preventDefault();
  };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', onBlur);

  const move = new THREE.Vector3();

  return {
    object, body,
    get position() { return object.position; },
    get yaw() { return yaw; },
    get speed() { return Math.hypot(body.vel.x, body.vel.z); },
    /** 在室内卡住时只往上抬几格，不会被送到楼顶 */
    setWorld(w, { indoor = false } = {}) { world = w; indoors = indoor; },
    setEnabled(v) { enabled = v; if (!v) keys.clear(); },
    setSkin(s) {
      object.remove(ch.root);
      ch.dispose();
      ch = createCharacter(textureFromPixels(s.pixels), s.slim);
      object.add(ch.root);
    },
    /** 传送到 (x, z)；y 从 fromY（默认最高处）往下找能站的位置 */
    teleport(x, z, facing, fromY) {
      if (!world) return;
      body.pos.x = x; body.pos.z = z;
      body.pos.y = standHeight(world, x, z, fromY);
      body.vel.x = body.vel.y = body.vel.z = 0;
      if (facing != null) yaw = facing;
      object.position.set(body.pos.x, body.pos.y, body.pos.z);
    },
    /** cameraYaw：镜头水平角（弧度），决定 WASD 的方向 */
    update(dt, cameraYaw) {
      time += dt;
      if (!world) return;
      move.set(0, 0, 0);
      if (enabled) {
        if (keys.has('KeyW') || keys.has('ArrowUp')) move.z -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) move.z += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) move.x -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) move.x += 1;
      }
      const running = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const target = move.lengthSq() ? (running ? RUN : WALK) : 0;
      if (move.lengthSq()) {
        move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraYaw);
        const want = Math.atan2(move.x, move.z);
        let d = want - yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw += d * Math.min(1, dt * 12);
      }
      // 平滑加减速
      const k = 1 - Math.exp(-dt * (body.onGround ? 14 : 3));
      body.vel.x += (move.x * target - body.vel.x) * k;
      body.vel.z += (move.z * target - body.vel.z) * k;
      jumpBuffer -= dt;
      if (enabled && (keys.has('Space') || jumpBuffer > 0) && body.onGround) { body.vel.y = JUMP; body.onGround = false; jumpBuffer = 0; }
      // 大步长拆成小步，防止穿墙
      const steps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < steps; i++) stepBody(world, body, dt / steps);
      if (body.pos.y < -20 || collides(world, body.pos)) this.teleport(body.pos.x, body.pos.z, null, indoors ? body.pos.y + 3 : undefined);
      object.position.set(body.pos.x, body.pos.y, body.pos.z);
      object.rotation.y = yaw;
      animateCharacter(ch, { speed: this.speed, onGround: body.onGround, time }, dt);
    },
    dispose() {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
      scene.remove(object);
      ch.dispose();
    }
  };
}
