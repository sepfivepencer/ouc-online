// 把 mesher 输出的 TypedArray 变成 Three.js 网格，按区块管理，并按距离切换近景/远景（LOD）。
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
   * @param {{chunkSize:number, lodDistance?:number}} opts
   */
  constructor(parent, materials, opts) {
    this.group = new THREE.Group();
    this.group.name = 'chunks';
    parent.add(this.group);
    this.materials = materials;
    this.chunkSize = opts.chunkSize;
    this.lodDistance = opts.lodDistance ?? 180;
    /** @type {Map<string, {cx:number, cz:number, near:THREE.Mesh[], far:THREE.Mesh[], lod:number}>} */
    this.entries = new Map();
  }

  _meshes(arrays, cx, cz, scale, key, shadows) {
    const out = [];
    for (const kind of ['opaque', 'transparent']) {
      if (!arrays?.[kind]) continue;
      const mesh = new THREE.Mesh(toGeometry(arrays[kind]), this.materials[kind]);
      mesh.position.set(cx * this.chunkSize, 0, cz * this.chunkSize);
      mesh.scale.setScalar(scale);
      mesh.castShadow = shadows && kind === 'opaque';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData.chunk = key;
      mesh.userData.lod = scale > 1 ? 1 : 0;
      if (kind === 'transparent') mesh.renderOrder = 1;
      this.group.add(mesh);
      out.push(mesh);
    }
    return out;
  }

  /** 设置（或替换）一个区块：near = 近景网格，far = 远景（降采样 2 倍）网格 */
  set(key, cx, cz, near, far) {
    this.remove(key);
    const e = { cx, cz, lod: -1, near: this._meshes(near, cx, cz, 1, key, true), far: this._meshes(far, cx, cz, 2, key, false) };
    this.entries.set(key, e);
    this._apply(e, 0);
  }

  /** 临时换掉一个区块的近景网格（进楼时用），返回还原函数 */
  swapNear(key, arrays) {
    const e = this.entries.get(key);
    if (!e) return () => {};
    const old = e.near;
    for (const m of old) m.visible = false;
    const fresh = e.near = this._meshes(arrays, e.cx, e.cz, 1, key, true);
    for (const m of fresh) m.visible = e.lod === 0;
    return () => {
      for (const m of fresh) { this.group.remove(m); m.geometry.dispose(); }
      if (this.entries.get(key) !== e) return;
      e.near = old;
      for (const m of old) m.visible = e.lod === 0;
    };
  }

  _apply(e, lod) {
    if (e.lod === lod) return;
    e.lod = lod;
    for (const m of e.near) m.visible = lod === 0;
    for (const m of e.far) m.visible = lod === 1 || !e.near.length;
  }

  /** 按相机位置切换细节；带一点滞后，避免在边界来回切换 */
  updateLod(cameraPos) {
    const S = this.chunkSize, d0 = this.lodDistance;
    for (const e of this.entries.values()) {
      if (!e.far.length) continue;
      const dx = (e.cx + 0.5) * S - cameraPos.x, dz = (e.cz + 0.5) * S - cameraPos.z;
      const d = Math.hypot(dx, dz, Math.max(0, cameraPos.y - 40) * 0.5);
      const lod = e.lod === 1 ? (d < d0 - 16 ? 0 : 1) : (d > d0 + 16 ? 1 : 0);
      this._apply(e, lod);
    }
  }

  /** 用于点选：只返回近景网格 */
  pickTargets() {
    const out = [];
    for (const e of this.entries.values()) for (const m of e.near) out.push(m);
    return out;
  }

  remove(key) {
    const e = this.entries.get(key);
    if (!e) return;
    for (const m of [...e.near, ...e.far]) { this.group.remove(m); m.geometry.dispose(); }
    this.entries.delete(key);
  }

  clear() { for (const k of [...this.entries.keys()]) this.remove(k); }

  stats() {
    let tris = 0, visible = 0;
    for (const e of this.entries.values()) for (const m of [...e.near, ...e.far]) {
      if (m.visible) { visible++; tris += m.geometry.index.count / 3; }
    }
    return { chunks: this.entries.size, meshes: visible, triangles: tris };
  }
}
