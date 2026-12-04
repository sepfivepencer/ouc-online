// 东门 / 西门。待精细化（牌坊造型）。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildGate(group, b, { mainMat, tagMesh }) {
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, 8), mainMat);
  leftPillar.position.set(0, b.h / 2, -b.d / 2 + 4);
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, 8), mainMat);
  rightPillar.position.set(0, b.h / 2, b.d / 2 - 4);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.85, 4, b.d), createMat(0x0284c7));
  beam.position.set(0, b.h - 2, 0);
  [leftPillar, rightPillar, beam].forEach((m) => { tagMesh(m, b); group.add(m); });
}
