// 室外球场与田径场。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildStadium(group, b, { tagMesh }) {
  const track = new THREE.Mesh(new THREE.BoxGeometry(b.w, 1.2, b.d), createMat(0xb91c1c, 0.8));
  track.position.y = 0.6;
  tagMesh(track, b);
  group.add(track);

  const pitch = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.68, 1.5, b.d * 0.72), createMat(0x16a34a, 0.9));
  pitch.position.y = 0.8;
  tagMesh(pitch, b);
  group.add(pitch);
}
