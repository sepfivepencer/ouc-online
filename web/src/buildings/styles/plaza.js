// 浩海广场。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildPlaza(group, b, { tagMesh }) {
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(b.w, 1.4, b.d), createMat(0x94a3b8, 0.7));
  plaza.position.y = 0.7;
  tagMesh(plaza, b);
  group.add(plaza);
  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 2.2, 32), createMat(0x0284c7));
  emblem.position.y = 1.2;
  tagMesh(emblem, b);
  group.add(emblem);
}
