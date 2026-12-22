// 路灯真正照亮地面：固定几盏点光源，夜里分配给离玩家最近的路灯（灯的总数不变，不会触发着色器重编译）。
import * as THREE from 'three';

export function createLampLights(scene, count = 4) {
  const lights = Array.from({ length: count }, () => {
    const l = new THREE.PointLight('#ffcf8a', 0, 22, 1.6);
    scene.add(l);
    return l;
  });
  let lamps = [],
    timer = 0;
  return {
    /** items：placeScenery 的结果 */
    setItems(items) {
      lamps = items
        .filter((i) => i.type === 'lamp' || i.type === 'lampSmall')
        .map((i) =>
          i.type === 'lamp'
            ? { x: i.x + Math.sin(i.rot) * 1.05, y: 6.2, z: i.z + Math.cos(i.rot) * 1.05, power: 60 }
            : { x: i.x, y: 4, z: i.z, power: 26 },
        );
      timer = 0;
    },
    update(dt, focus, night) {
      if (night < 0.05) {
        for (const l of lights) l.intensity = 0;
        return;
      }
      if ((timer -= dt) <= 0) {
        timer = 0.4;
        const near = lamps
          .map((p) => [(p.x - focus.x) ** 2 + (p.z - focus.z) ** 2, p])
          .filter((a) => a[0] < 70 * 70)
          .sort((a, b) => a[0] - b[0]);
        lights.forEach((l, i) => {
          const p = near[i]?.[1];
          l.userData.power = p?.power ?? 0;
          if (p) l.position.set(p.x, p.y, p.z);
        });
      }
      for (const l of lights) l.intensity = (l.userData.power ?? 0) * night;
    },
    dispose() {
      for (const l of lights) {
        scene.remove(l);
        l.dispose();
      }
    },
  };
}
