// 建筑共用材质。
import * as THREE from 'three';

export function createMat(color, roughness = 0.45, metalness = 0.15) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export const glassMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  roughness: 0.15,
  metalness: 0.7,
  transparent: true,
  opacity: 0.78
});

export const roofTileMat = new THREE.MeshStandardMaterial({
  color: 0xb91c1c,
  roughness: 0.65,
  metalness: 0.05
});
