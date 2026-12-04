// 科考船码头与“东方红3”示意。待精细化。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildPier(group, b, { tagMesh }) {
  // 科考船码头与东方红3科考船示意
  const quay = new THREE.Mesh(new THREE.BoxGeometry(22, 6, b.d), createMat(0x94a3b8));
  quay.position.set(-b.w / 2 + 11, 1.5, 0);
  tagMesh(quay, b);
  group.add(quay);

  [-42, -14, 14, 42].forEach((pz) => {
    const finger = new THREE.Mesh(new THREE.BoxGeometry(b.w - 20, 4, 12), createMat(0xcbd5e1));
    finger.position.set(10, 1, pz);
    tagMesh(finger, b);
    group.add(finger);
  });
  // 停泊科考船轮廓
  const shipHull = new THREE.Mesh(new THREE.BoxGeometry(58, 7, 13), createMat(0xffffff));
  shipHull.position.set(18, 3.5, -28);
  tagMesh(shipHull, b);
  group.add(shipHull);
  const shipBridge = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 10), createMat(0x0284c7));
  shipBridge.position.set(28, 10, -28);
  tagMesh(shipBridge, b);
  group.add(shipBridge);
}
