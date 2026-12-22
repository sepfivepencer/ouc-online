// 成批摆放的小物件：每种一个 InstancedMesh，只显示焦点附近的（按 32 米一格分桶）。
import * as THREE from 'three';

const BUCKET = 32;

export class PropField {
  /**
   * @param {THREE.Object3D} parent
   * @param {Record<string, {geometry:THREE.BufferGeometry, material:THREE.Material, radius:number, shadow?:boolean}>} types
   * @param {number} [range] 显示距离的倍数，手机上看近一些
   */
  constructor(parent, types, range = 1) {
    this.range = range;
    this.group = new THREE.Group();
    this.group.name = 'props';
    parent.add(this.group);
    this.types = types;
    this.meshes = {};
    this.buckets = {};
    this.last = new THREE.Vector3(1e9, 0, 1e9);
    this.hidden = new Set();
  }
  /** 整类隐藏 / 显示（例如荷花只在夏天开） */
  setHidden(type, hide) {
    if (this.hidden.has(type) === hide) return;
    if (hide) this.hidden.add(type);
    else this.hidden.delete(type);
    const m = this.meshes[type];
    if (m) m.visible = !hide && m.count > 0;
  }
  /** @param {Array<{type:string, x:number, y:number, z:number, rot?:number, scale?:number}>} items */
  setItems(items) {
    this.clear();
    const totals = {};
    for (const it of items) {
      const b = (this.buckets[it.type] ??= new Map());
      const k = `${Math.floor(it.x / BUCKET)},${Math.floor(it.z / BUCKET)}`;
      if (!b.has(k)) b.set(k, []);
      b.get(k).push(it);
      totals[it.type] = (totals[it.type] ?? 0) + 1;
    }
    for (const [type, n] of Object.entries(totals)) {
      const t = this.types[type];
      const mesh = new THREE.InstancedMesh(t.geometry, t.material, n);
      mesh.frustumCulled = false;
      mesh.castShadow = Boolean(t.shadow);
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
      this.meshes[type] = mesh;
    }
    this.last.set(1e9, 0, 1e9);
  }
  /** 焦点移动超过 12 米才重新挑选 */
  update(focus) {
    if (Math.hypot(focus.x - this.last.x, focus.z - this.last.z) < 12) return;
    this.last.copy(focus);
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      s = new THREE.Vector3();
    for (const [type, mesh] of Object.entries(this.meshes)) {
      const R = this.types[type].radius * this.range;
      let n = 0;
      const b0x = Math.floor((focus.x - R) / BUCKET),
        b1x = Math.floor((focus.x + R) / BUCKET);
      const b0z = Math.floor((focus.z - R) / BUCKET),
        b1z = Math.floor((focus.z + R) / BUCKET);
      for (let bz = b0z; bz <= b1z; bz++)
        for (let bx = b0x; bx <= b1x; bx++) {
          for (const it of this.buckets[type].get(`${bx},${bz}`) ?? []) {
            m.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.rot ?? 0), s.setScalar(it.scale ?? 1));
            mesh.setMatrixAt(n++, m);
          }
        }
      mesh.count = n;
      mesh.visible = n > 0 && !this.hidden.has(type);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  clear() {
    for (const m of Object.values(this.meshes)) {
      this.group.remove(m);
      m.dispose();
    }
    this.meshes = {};
    this.buckets = {};
  }
  dispose() {
    this.clear();
    for (const t of Object.values(this.types)) t.geometry.dispose();
    this.group.removeFromParent();
  }
}
