// MeshBuilder 的输出 -> Three.js 几何体
import * as THREE from 'three';

/** @param {ReturnType<import('./builder.js').MeshBuilder['finish']>} a */
export function smoothGeometry(a) {
  const g = new THREE.BufferGeometry();
  const set = (name, size, normalized = false) =>
    g.setAttribute(name, new THREE.BufferAttribute(a[name], size, normalized));
  set('position', 3);
  set('normal', 3, true);
  set('color', 3, true);
  set('tile', 1);
  set('glow', 1);
  set('uvm', 2);
  set('bev', 4);
  set('occ', 4);
  set('fac', 4);
  set('bid', 1);
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
