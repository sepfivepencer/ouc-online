// 把 mesher 输出的 TypedArray 变成 Three.js 网格，并按区块管理。
import * as THREE from 'three';

/** @param {import('./mesher.js').MeshArrays} a */
export function toGeometry(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  g.setAttribute('tile', new THREE.BufferAttribute(a.tile, 1));
  g.setAttribute('glow', new THREE.BufferAttribute(a.glow, 1));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export class ChunkMeshes {
  /**
   * @param {THREE.Object3D} parent
   * @param {{opaque: THREE.Material, transparent: THREE.Material}} materials
   * @param {number} chunkSize
   */
  constructor(parent, materials, chunkSize) {
    this.group = new THREE.Group();
    this.group.name = 'chunks';
    parent.add(this.group);
    this.materials = materials;
    this.chunkSize = chunkSize;
    /** @type {Map<string, {opaque?:THREE.Mesh, transparent?:THREE.Mesh}>} */
    this.meshes = new Map();
  }

  /** 设置（或替换）某个区块的网格 */
  set(key, cx, cz, arrays) {
    this.remove(key);
    const entry = {};
    for (const kind of ['opaque', 'transparent']) {
      if (!arrays[kind]) continue;
      const mesh = new THREE.Mesh(toGeometry(arrays[kind]), this.materials[kind]);
      mesh.position.set(cx * this.chunkSize, 0, cz * this.chunkSize);
      mesh.castShadow = kind === 'opaque';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData.chunk = key;
      if (kind === 'transparent') mesh.renderOrder = 1;
      this.group.add(mesh);
      entry[kind] = mesh;
    }
    this.meshes.set(key, entry);
  }

  remove(key) {
    const e = this.meshes.get(key);
    if (!e) return;
    for (const m of Object.values(e)) { this.group.remove(m); m.geometry.dispose(); }
    this.meshes.delete(key);
  }

  clear() { for (const k of [...this.meshes.keys()]) this.remove(k); }

  get triangleCount() {
    let n = 0;
    for (const e of this.meshes.values()) for (const m of Object.values(e)) n += m.geometry.index.count / 3;
    return n;
  }
}
