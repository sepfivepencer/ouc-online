// 点击（非拖拽）时射线拾取建筑。
import * as THREE from 'three';

export function setupPicking({ renderer, camera, meshes, onPick, onPointerDown }) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPos = { x: 0, y: 0 };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPos = { x: e.clientX, y: e.clientY };
    onPointerDown?.();
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    // 触屏手指抖动比鼠标大，容差放宽
    const tolerance = e.pointerType === 'touch' ? 10 : 5;
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > tolerance) return;
    if (!e.isPrimary) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    if (hits.length > 0 && hits[0].object.userData.building) {
      onPick(hits[0].object.userData.building);
    }
  });
}
