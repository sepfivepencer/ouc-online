// 相机平滑飞行：设定目标后每帧插值，用户拖拽时取消。
import * as THREE from 'three';

export function createCameraFlight(camera, controls) {
  let flyTarget = null;
  let flyCamPos = null;

  return {
    flyTo(target, camPos) {
      flyTarget = target.clone();
      flyCamPos = camPos.clone();
    },
    flyToBuilding(b) {
      this.flyTo(
        new THREE.Vector3(b.x, b.h * 0.35, b.z),
        new THREE.Vector3(b.x + 120, Math.max(95, b.h + 75), b.z + 150)
      );
    },
    cancel() {
      flyTarget = null;
      flyCamPos = null;
    },
    update() {
      if (!flyTarget || !flyCamPos) return;
      controls.target.lerp(flyTarget, 0.08);
      camera.position.lerp(flyCamPos, 0.08);
      if (camera.position.distanceTo(flyCamPos) < 1.5) this.cancel();
    }
  };
}
