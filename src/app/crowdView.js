// 把同一所学校里的其他人画在校园里：角色跟着走动，头顶有昵称，点一下可以私聊或加好友。数据在 crowd.js。
import * as THREE from 'three';
import { el } from './ui.js';
import { createCrowd, SEND_MS, toWire, fromWire } from './crowd.js';
import { createCharacter, animateCharacter } from './character/model.js';
import { encodeAvatar } from './character/avatar.js';
import { overhead } from './labels.js';
import { toPlace, toWorld } from './spawn.js';
import { isTouch } from './device.js';
import { raycastVoxels } from '../engine/raycast.js';

/** 太远的人不画（米）；人多时只画最近的几个。一个角色有 5 万个三角形，所以手机上少画一些，也不画影子 */
const LIMIT = { desktop: { far: 150, people: 20 }, touch: { far: 80, people: 6 } };
/** 身高和头顶昵称的高度（米） */
const HEIGHT = 1.8,
  NAME_AT = 2.1;
/** 按下和松开之间移动不超过这么多像素、不超过这么久（毫秒）才算点一下，不然是在转视角 */
const TAP_MOVE = 8,
  TAP_MS = 400;
/** 点了一个人以后，「加好友」按钮显示多久（毫秒） */
const ASK_MS = 6000;

/**
 * @param {object} view campusView.js 的结果
 * @param {HTMLElement} parent 昵称放在哪里
 * @param {object} opts
 * @param {ReturnType<import('./chatRoom.js').createChatRoom>} opts.room
 * @param {()=>{avatar:object, pose:import('./crowd.js').Pose|null}} opts.me 我现在的样子和位置；pose 是 null 表示别人看不见我（在室内）
 * @param {(person:{id?:string, name?:string})=>HTMLElement|null} opts.onPick 点了一个人；返回的按钮放在 TA 的昵称旁边
 * @param {(id:string)=>boolean} opts.isFriend
 */
export function createCrowdView(view, parent, { room, me, onPick, isFriend }) {
  const { scene, camera, world, config } = view;
  const dom = view.renderer.domElement;
  const crowd = createCrowd((at) => {
    const { place, y, air, sliding } = fromWire(at);
    return { ...toWorld(view, place), y: y / config.voxelSize, air, sliding };
  });
  const layer = el('div', { class: 'names' });
  parent.append(layer);
  /** 正在画的人。编号 -> {人, 角色, 头顶的昵称} */
  const drawn = new Map();
  let time = 0,
    pickTimer = 0,
    sendTimer = 0;

  // ---- 报告自己 ----
  /** 房间会不会转发位置：接口还没更新时，发过去会被当成乱发而断开 */
  let supported = false,
    sentAvatar = null,
    sentPlace = '';
  const stopListening = room.listen({
    crowd(msg) {
      if (msg.type === 'hello') {
        supported = Boolean(msg.key);
        sentAvatar = null; // 新的连接，重新报告样子
      }
      crowd.receive(msg);
    },
  });
  function report() {
    if (!supported || room.state.status !== 'open') return;
    const { avatar, pose } = me();
    const at = pose && toWire(toPlace(view, pose), { ...pose, y: pose.y * config.voxelSize });
    const place = JSON.stringify(at);
    const alone = room.state.online.length + room.state.guests < 2;
    if (avatar !== sentAvatar) room.appear(encodeAvatar(avatar), at);
    else if (!alone && place !== sentPlace) room.move(at);
    else return; // 没有别人在，或者没动：不发，省额度
    sentAvatar = avatar;
    sentPlace = place;
  }

  // ---- 画别人 ----
  function show(person) {
    const button = el('button', { type: 'button', class: 'name', onclick: () => pick(person.key) });
    const node = el('div', { class: 'name-spot' }, button);
    const ch = createCharacter(person.avatar);
    if (isTouch())
      ch.root.traverse((o) => {
        o.castShadow = false;
      });
    scene.add(ch.root);
    layer.append(node);
    return { person, ch, node, button, head: new THREE.Vector3(), askTimer: 0 };
  }
  function hide(key) {
    const d = drawn.get(key);
    drawn.delete(key);
    clearTimeout(d.askTimer);
    d.node.remove();
    scene.remove(d.ch.root);
    d.ch.dispose();
  }
  /** 决定画哪些人：离 focus 最近的几个。做一个角色要几毫秒到几十毫秒，所以一次只加一个 */
  function choose(focus, now) {
    const limit = LIMIT[isTouch() ? 'touch' : 'desktop'];
    const near = [...crowd.people.values()]
      .filter((p) => p.track)
      .map((p) => {
        const { x, z } = p.track.at(now);
        return { p, d: Math.hypot(x - focus.x, z - focus.z) };
      })
      .filter((o) => o.d < limit.far)
      .sort((a, b) => a.d - b.d)
      .slice(0, limit.people)
      .map((o) => o.p);
    // 换了形象或昵称的是一个新的 person，也要重做
    for (const [key, { person }] of drawn) if (!near.includes(person)) hide(key);
    const next = near.find((p) => !drawn.has(p.key));
    if (next) drawn.set(next.key, show(next));
    for (const { person, button } of drawn.values()) {
      const friend = Boolean(person.id) && isFriend(person.id);
      button.textContent = `${friend ? '💬 ' : ''}${person.name ?? '同学'}`;
      button.classList.toggle('friend', friend);
    }
  }

  // ---- 点一个人 ----
  function pick(key) {
    const d = drawn.get(key);
    if (!d) return;
    clearTimeout(d.askTimer);
    const ask = onPick(d.person);
    d.node.replaceChildren(d.button, ...(ask ? [ask] : []));
    d.askTimer = setTimeout(() => d.node.replaceChildren(d.button), ASK_MS);
  }
  const ray = new THREE.Raycaster(),
    feet = new THREE.Vector3(),
    top = new THREE.Vector3(),
    onRay = new THREE.Vector3();
  /** 画面上这一点是谁；被楼挡住的不算 */
  function whoIsAt(clientX, clientY) {
    const box = dom.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * 2 - 1,
      y = 1 - ((clientY - box.top) / box.height) * 2;
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    let best = null,
      nearest = Infinity;
    for (const [key, { ch }] of drawn) {
      feet.copy(ch.root.position);
      top.copy(feet).setY(feet.y + HEIGHT);
      const dist = camera.position.distanceTo(feet);
      const width = Math.max(0.45, dist * 0.02); // 远处的人很小，放宽一点才点得中
      if (dist < nearest && ray.ray.distanceSqToSegment(feet, top, onRay) < width ** 2) {
        best = key;
        nearest = dist;
      }
    }
    if (!best) return null;
    return raycastVoxels(world, ray.ray.origin, ray.ray.direction, nearest - 1) ? null : best;
  }
  let down = null;
  const onDown = (e) => {
    down = down ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp }; // 第二根手指按下就不算点
  };
  const onUp = (e) => {
    const d = down;
    down = null;
    if (d?.id !== e.pointerId || e.timeStamp - d.at > TAP_MS) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MOVE) return;
    const key = whoIsAt(e.clientX, e.clientY);
    if (key) pick(key);
  };
  const onCancel = () => {
    down = null;
  };
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointercancel', onCancel);

  return {
    /** @param {{x:number, z:number}} focus 玩家的位置；鸟瞰时是镜头看着的地方 @param {boolean} visible 在室内时看不见外面的人 */
    update(dt, focus, visible) {
      time += dt;
      if ((sendTimer -= dt) <= 0) {
        sendTimer = SEND_MS / 1000;
        report();
      }
      const now = performance.now();
      if ((pickTimer -= dt) <= 0) {
        pickTimer = 0.2;
        choose(focus, now);
      }
      layer.classList.toggle('hidden', !visible);
      const put = overhead(layer, camera);
      for (const d of drawn.values()) {
        const { root } = d.ch;
        root.visible = visible && Boolean(d.person.track);
        if (!root.visible) {
          d.node.style.display = 'none';
          continue;
        }
        const p = d.person.track.at(now);
        const turn = dt > 0 ? Math.atan2(Math.sin(p.yaw - root.rotation.y), Math.cos(p.yaw - root.rotation.y)) / dt : 0;
        root.position.set(p.x, p.y, p.z);
        root.rotation.y = p.yaw;
        animateCharacter(d.ch, { speed: p.speed, onGround: !p.air, time, turn, sliding: p.sliding }, dt);
        put(d.node, d.head.copy(root.position), NAME_AT);
      }
    },
    dispose() {
      stopListening();
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onCancel);
      for (const key of [...drawn.keys()]) hide(key);
      layer.remove();
    },
  };
}
