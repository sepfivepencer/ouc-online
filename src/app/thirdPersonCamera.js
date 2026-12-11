// 第三人称镜头：跟随角色，鼠标拖动旋转，滚轮调距离，遇到墙自动拉近（体素射线），不穿模。
import * as THREE from 'three';
import { raycastVoxels } from '../engine/raycast.js';

export function createThirdPersonCamera(camera, dom) {
  const state = { yaw: Math.PI, pitch: 0.35, dist: 7, minDist: 1.5, maxDist: 24, actual: 7 };
  let dragging = false, lastX = 0, lastY = 0, enabled = true;
  const target = new THREE.Vector3();

  const onDown = (e) => {
    if (!enabled || e.button > 2) return;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    dom.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!dragging) return;
    state.yaw -= (e.clientX - lastX) * 0.005;
    state.pitch = THREE.MathUtils.clamp(state.pitch + (e.clientY - lastY) * 0.004, -0.6, 1.35);
    lastX = e.clientX; lastY = e.clientY;
  };
  const onUp = () => { dragging = false; };
  const onWheel = (e) => {
    if (!enabled) return;
    e.preventDefault();
    state.dist = THREE.MathUtils.clamp(state.dist * Math.exp(e.deltaY * 0.001), state.minDist, state.maxDist);
  };
  const onContext = (e) => e.preventDefault();
  dom.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  dom.addEventListener('wheel', onWheel, { passive: false });
  dom.addEventListener('contextmenu', onContext);

  const dir = new THREE.Vector3();
  return {
    state,
    get yaw() { return state.yaw; },
    setEnabled(v) { enabled = v; dragging = false; },
    /** 每帧：focus = 角色脚底位置 */
    update(dt, focus, world) {
      target.set(focus.x, focus.y + 1.55, focus.z);
      // 镜头在角色身后：方向 = (sin yaw, ·, cos yaw) 的反方向
      dir.set(Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), Math.cos(state.yaw) * Math.cos(state.pitch));
      let want = state.dist;
      if (world) {
        const hit = raycastVoxels(world, target, dir, state.dist + 0.5);
        if (hit) want = Math.max(0.4, hit.dist - 0.35);
      }
      // 拉近立即生效（不穿模），拉远平滑
      state.actual = want < state.actual ? want : THREE.MathUtils.lerp(state.actual, want, 1 - Math.exp(-dt * 4));
      camera.position.copy(target).addScaledVector(dir, state.actual);
      camera.lookAt(target);
    },
    dispose() {
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContext);
    }
  };
}
