// 玩家：键盘或触屏摇杆移动 + 重力/碰撞/上台阶 + 程序动画。镜头由 thirdPersonCamera 控制。
import * as THREE from 'three';
import { stepBody, collides, standHeight } from '../engine/physics.js';
import { createCharacter, animateCharacter } from './character/model.js';
import { createSlide } from './slide.js';

const JUMP = 8.6;
/** 移动速度（米/秒）：室内空间小，冲刺慢一些 */
export const SPEED = { walk: 4.3, sprint: 14, sprintIndoor: 8.5 };

/** 按住 Shift 时的目标速度 */
export const moveSpeed = (sprinting, indoors) =>
  !sprinting ? SPEED.walk : indoors ? SPEED.sprintIndoor : SPEED.sprint;

export function createPlayer(scene, avatar) {
  const object = new THREE.Group();
  object.name = 'player';
  let ch = createCharacter(avatar);
  object.add(ch.root);
  scene.add(object);

  const body = { pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: false };
  const keys = new Set();
  let yaw = 0; // 角色朝向（弧度，0 = 朝 +z/南）
  let time = 0;
  let world = null,
    indoors = false;
  let enabled = true;
  let jumpBuffer = 0,
    slideBuffer = 0;
  const slide = createSlide();
  const stick = { x: 0, z: 0, run: false }; // 触屏摇杆，长度 0~1

  const onKey = (e) => {
    const k = e.code;
    if (e.type === 'keyup') {
      keys.delete(k);
      return;
    } // 焦点在输入框里松开也要算，否则会一直跑
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    keys.add(k);
    if (k === 'Space' && !e.repeat) jumpBuffer = 0.2; // 按得很快也不会丢
    if (k === 'KeyC' && !e.repeat && !e.metaKey && !e.ctrlKey) slideBuffer = 0.25; // 快落地时按也算
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(k)) e.preventDefault();
  };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', onBlur);

  const move = new THREE.Vector3();

  return {
    object,
    body,
    get position() {
      return object.position;
    },
    get yaw() {
      return yaw;
    },
    get avatar() {
      return ch.avatar;
    },
    get speed() {
      return Math.hypot(body.vel.x, body.vel.z);
    },
    /** 冲刺程度 0~1（走路为 0），镜头用它拉宽视野 */
    get sprint() {
      return THREE.MathUtils.clamp((this.speed - SPEED.walk) / (SPEED.sprint - SPEED.walk), 0, 1);
    },
    /** 身体压低的程度 0~1（滑铲时），镜头跟着降低 */
    get low() {
      return ch.slide;
    },
    /** 在室内卡住时只往上抬几格，不会被送到楼顶 */
    setWorld(w, { indoor = false } = {}) {
      world = w;
      indoors = indoor;
    },
    setEnabled(v) {
      enabled = v;
      if (!v) {
        keys.clear();
        slide.stop();
        stick.x = stick.z = 0;
      }
    },
    /** 触屏摇杆：x 正 = 右，z 正 = 后，长度 0~1 决定快慢 */
    setStick(x, z) {
      if (enabled) {
        stick.x = x;
        stick.z = z;
      }
    },
    /** 触屏「跑」开关 */
    setRun(on) {
      stick.run = on;
    },
    jump() {
      if (enabled) jumpBuffer = 0.2;
    },
    slide() {
      if (enabled) slideBuffer = 0.2;
    },
    setAvatar(a) {
      object.remove(ch.root);
      ch.dispose();
      ch = createCharacter(a);
      object.add(ch.root);
    },
    /** 传送到 (x, z)；y 从 fromY（默认最高处）往下找能站的位置 */
    teleport(x, z, facing, fromY) {
      if (!world) return;
      slide.stop();
      body.pos.x = x;
      body.pos.z = z;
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
      let turn = 0; // 转身角速度，人物会往转弯方向侧身
      if (enabled) {
        if (keys.has('KeyW') || keys.has('ArrowUp')) move.z -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) move.z += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) move.x -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) move.x += 1;
      }
      const byStick = !move.lengthSq();
      if (byStick) move.set(stick.x, 0, stick.z);
      const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || (byStick && stick.run);
      const target = moveSpeed(running, indoors) * Math.min(1, move.length());
      let want = null;
      if (move.lengthSq()) {
        move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraYaw);
        want = Math.atan2(move.x, move.z);
      }
      slideBuffer -= dt;
      if (enabled && slideBuffer > 0 && body.onGround && slide.start(this.speed, Math.atan2(body.vel.x, body.vel.z)))
        slideBuffer = 0;
      const slideSpeed = slide.update(dt, want);
      const face = slide.active ? slide.dir : want;
      if (face != null) {
        let d = face - yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const step = d * Math.min(1, dt * 12);
        yaw += step;
        turn = step / Math.max(dt, 1e-3);
      }
      // 平滑加减速
      const rate = !body.onGround ? 3 : target > SPEED.walk && this.speed < target ? 5 : 14; // 起跑有个加速过程，松手很快停下
      const k = 1 - Math.exp(-dt * rate);
      if (slide.active) {
        body.vel.x = Math.sin(slide.dir) * slideSpeed;
        body.vel.z = Math.cos(slide.dir) * slideSpeed;
      } else {
        body.vel.x += (move.x * target - body.vel.x) * k;
        body.vel.z += (move.z * target - body.vel.z) * k;
      }
      jumpBuffer -= dt;
      if (enabled && (keys.has('Space') || jumpBuffer > 0) && body.onGround) {
        body.vel.y = JUMP;
        body.onGround = false;
        jumpBuffer = 0;
        slide.stop();
      } // 滑铲中起跳会带着当前速度
      // 大步长拆成小步，防止穿墙
      const steps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < steps; i++) stepBody(world, body, dt / steps);
      if (slide.active && this.speed < slideSpeed * 0.4) slide.stop(); // 撞墙就停
      if (body.pos.y < -20 || collides(world, body.pos))
        this.teleport(body.pos.x, body.pos.z, null, indoors ? body.pos.y + 3 : undefined);
      object.position.set(body.pos.x, body.pos.y, body.pos.z);
      object.rotation.y = yaw;
      animateCharacter(ch, { speed: this.speed, onGround: body.onGround, time, turn, sliding: slide.active }, dt);
    },
    dispose() {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
      scene.remove(object);
      ch.dispose();
    },
  };
}
