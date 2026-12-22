// 跟随镜头：第三人称（鼠标或单指拖动旋转，滚轮或双指调距离，遇到墙自动拉近，不穿模）和第一人称（眼睛位置，拖动看四周）。
import * as THREE from 'three';
import { raycastVoxels } from '../engine/raycast.js';

/** 眼睛高度（米），角色身高 1.8 */
const EYE = 1.62;
/** 第三人称默认距离（米），滚轮可调 */
const DIST = 4.3;
/** 冲刺时视野最多加宽多少度 */
const SPRINT_FOV = 12;

export function createThirdPersonCamera(camera, dom) {
  const state = { yaw: Math.PI, pitch: 0.32, dist: DIST, minDist: 1.5, maxDist: 24, actual: DIST, firstPerson: false };
  const baseNear = camera.near,
    baseFov = camera.fov;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const setFov = (v) => {
    if (Math.abs(camera.fov - v) < 0.01) return;
    camera.fov = v;
    camera.updateProjectionMatrix();
  };
  let enabled = true;
  /** 按在画面上的手指（或鼠标）。按摇杆的手指不在里面，所以可以边走边转视角 */
  const pointers = new Map();
  const target = new THREE.Vector3();

  const onDown = (e) => {
    if (!enabled || e.button > 2) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dom.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    const spread = () => {
      const [a, b] = pointers.values();
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const before = pointers.size > 1 ? spread() : 0;
    p.x = e.clientX;
    p.y = e.clientY;
    if (before) {
      // 双指张开拉近，捏合拉远
      if (!state.firstPerson)
        state.dist = THREE.MathUtils.clamp((state.dist * before) / Math.max(1, spread()), state.minDist, state.maxDist);
      return;
    }
    const k = e.pointerType === 'touch' ? 1.4 : 1; // 手机屏幕窄，转得快一点
    state.yaw -= dx * 0.005 * k;
    state.pitch = state.firstPerson
      ? THREE.MathUtils.clamp(state.pitch + dy * 0.004 * k, -1.45, 1.45)
      : THREE.MathUtils.clamp(state.pitch + dy * 0.004 * k, -0.6, 1.35);
  };
  const onUp = (e) => {
    pointers.delete(e.pointerId);
  };
  const onWheel = (e) => {
    if (!enabled || state.firstPerson) return;
    e.preventDefault();
    // 按住 Shift 时浏览器会把滚轮变成横向滚动
    state.dist = THREE.MathUtils.clamp(
      state.dist * Math.exp((e.deltaY || e.deltaX) * 0.001),
      state.minDist,
      state.maxDist,
    );
  };
  const onContext = (e) => e.preventDefault();
  dom.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  dom.addEventListener('wheel', onWheel, { passive: false });
  dom.addEventListener('contextmenu', onContext);

  const dir = new THREE.Vector3();
  return {
    state,
    get yaw() {
      return state.yaw;
    },
    get firstPerson() {
      return state.firstPerson;
    },
    setEnabled(v) {
      enabled = v;
      pointers.clear();
      if (!v) setFov(baseFov);
    },
    /** 第一人称：镜头放到眼睛高度，近裁剪面调小以免贴墙时穿帮 */
    setFirstPerson(v) {
      state.firstPerson = v;
      state.pitch = v ? 0 : 0.32;
      camera.near = v ? Math.min(baseNear, 0.1) : baseNear;
      camera.updateProjectionMatrix();
    },
    /** 每帧：focus = 角色脚底位置，sprint = 冲刺程度 0~1，low = 身体压低程度 0~1（滑铲） */
    update(dt, focus, world, sprint = 0, low = 0) {
      if (!calm) setFov(THREE.MathUtils.lerp(camera.fov, baseFov + SPRINT_FOV * sprint, 1 - Math.exp(-dt * 6)));
      // 镜头在角色身后：方向 = (sin yaw, ·, cos yaw) 的反方向
      dir.set(
        Math.sin(state.yaw) * Math.cos(state.pitch),
        Math.sin(state.pitch),
        Math.cos(state.yaw) * Math.cos(state.pitch),
      );
      if (state.firstPerson) {
        camera.position.set(focus.x, focus.y + EYE - 0.85 * low, focus.z);
        target.copy(camera.position).sub(dir);
        camera.lookAt(target);
        return;
      }
      target.set(focus.x, focus.y + 1.55 - 0.5 * low, focus.z);
      // 冲刺时视野变宽会让人物显小，镜头按比例靠近，人物在画面里的大小不变
      const dist =
        (state.dist * Math.tan(THREE.MathUtils.degToRad(baseFov / 2))) /
        Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      let want = dist;
      if (world) {
        const hit = raycastVoxels(world, target, dir, dist + 0.5);
        if (hit) want = Math.max(0.4, hit.dist - 0.35);
      }
      // 拉近立即生效（不穿模），拉远平滑
      state.actual = want < state.actual ? want : THREE.MathUtils.lerp(state.actual, want, 1 - Math.exp(-dt * 4));
      camera.position.copy(target).addScaledVector(dir, state.actual);
      camera.lookAt(target);
    },
    dispose() {
      setFov(baseFov);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContext);
    },
  };
}
