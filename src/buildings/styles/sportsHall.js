// 体育教学中心及游泳馆。待精细化（双馆连廊 + 屋顶采光天窗）。
import * as THREE from 'three';
import { glassMat } from '../materials.js';

export function buildSportsHall(group, b, { mainMat, tagMesh }) {
  // 游泳馆 + 体育教学中心双馆连廊
  const pool = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.42, b.h * 0.85, b.d * 0.85), mainMat);
  pool.position.set(-b.w * 0.26, (b.h * 0.85) / 2, 0);
  tagMesh(pool, b);
  group.add(pool);

  const gym = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.46, b.h, b.d), mainMat);
  gym.position.set(b.w * 0.24, b.h / 2, 0);
  tagMesh(gym, b);
  group.add(gym);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.2, 8, 18), glassMat);
  bridge.position.set(0, b.h * 0.5, 0);
  tagMesh(bridge, b);
  group.add(bridge);
}
