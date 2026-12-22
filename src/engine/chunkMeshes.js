// 把 mesher 输出的 TypedArray 变成 Three.js 网格，并按距离切换近景/远景（LOD）。
// - 远景：每 4×4 个区块合成一个网格（Worker 里合好），靠 geometry.groups 决定画哪些区块，绘制次数少
// - 近景：只为镜头附近的区块现做，走远了就释放。整所学校的近景一次做完要占上 GB 内存，手机会闪退
import * as THREE from 'three';
import { meshChunk } from './mesher.js';

/** 走出近景范围这么远（米）之后释放近景网格 */
const KEEP = 64;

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

/** 把相邻的索引范围并起来：ranges 按顺序首尾相接，visible(key) 为真的才保留 */
export function visibleGroups(ranges, visible) {
  const out = [];
  for (const r of ranges) {
    if (!visible(r.key)) continue;
    const last = out[out.length - 1];
    if (last && last.start + last.count === r.start) last.count += r.count;
    else out.push({ start: r.start, count: r.count });
  }
  return out;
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
    /** @type {Map<string, {key:string, cx:number, cz:number, near:THREE.Mesh[]|null, lod:number, d:number, pinned:boolean, region:object}>} */
    this.entries = new Map();
    /** @type {Array<{meshes:Array<{mesh:THREE.Mesh, ranges:Array<{key:string, start:number, count:number}>}>, dirty:boolean}>} */
    this.regions = [];
    this.world = null;
    this.queue = [];
    this.last = new THREE.Vector3(Infinity, 0, 0);
  }

  _add(arrays, kind, x, z, scale) {
    const mesh = new THREE.Mesh(toGeometry(arrays), this.materials[kind]);
    // 远景一格是 2 米，地面会比近景高 1 米；往下放一点，交界处才不会露出缝
    mesh.position.set(x, 1 - scale, z);
    mesh.scale.setScalar(scale);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (kind === 'transparent') mesh.renderOrder = 1;
    this.group.add(mesh);
    return mesh;
  }

  /** 加入一片远景：far 是 mergeRegion 的结果，chunks 是里面的区块 */
  addRegion({ x, z, chunks, far }) {
    const region = { meshes: [], dirty: true };
    for (const kind of ['opaque', 'transparent']) {
      if (!far[kind]) continue;
      const { ranges, ...arrays } = far[kind];
      const mesh = this._add(arrays, kind, x, z, 2);
      mesh.material = [mesh.material]; // 数组材质才会按 groups 绘制
      region.meshes.push({ mesh, ranges });
    }
    for (const c of chunks)
      this.entries.set(c.key, {
        key: c.key,
        cx: c.cx,
        cz: c.cz,
        near: null,
        lod: 1,
        d: Infinity,
        pinned: false,
        region,
      });
    this.regions.push(region);
    this._refresh(region);
  }

  /** 整个世界收齐后调用，之后才开始做近景（区块边缘要看相邻区块） */
  setWorld(world) {
    this.world = world;
    this.last.x = Infinity;
  }

  _near(arrays, e) {
    const out = [];
    for (const kind of ['opaque', 'transparent']) {
      if (!arrays[kind]) continue;
      const mesh = this._add(arrays[kind], kind, e.cx * this.chunkSize, e.cz * this.chunkSize, 1);
      mesh.castShadow = kind === 'opaque';
      mesh.userData.chunk = e.key;
      out.push(mesh);
    }
    return out;
  }
  _free(meshes) {
    for (const m of meshes ?? []) {
      this.group.remove(m);
      m.geometry.dispose();
    }
  }
  _build(e) {
    e.near = this._near(meshChunk(this.world, this.world.chunkAt(e.cx, e.cz)), e);
    this._show(e);
  }
  /** 近景做好了才换下远景，中间不会出现空洞 */
  _show(e) {
    for (const m of e.near ?? []) m.visible = e.lod === 0;
    e.region.dirty = true;
  }
  _refresh(region) {
    region.dirty = false;
    const far = (key) => {
      const e = this.entries.get(key);
      return !(e.lod === 0 && e.near);
    };
    for (const { mesh, ranges } of region.meshes) {
      mesh.geometry.clearGroups();
      for (const g of visibleGroups(ranges, far)) mesh.geometry.addGroup(g.start, g.count, 0);
      mesh.visible = mesh.geometry.groups.length > 0;
    }
  }

  /** 临时换掉一个区块的近景网格（进楼时用），返回还原函数 */
  swapNear(key, arrays) {
    const e = this.entries.get(key);
    if (!e) return () => {};
    const old = e.near;
    for (const m of old ?? []) m.visible = false;
    const fresh = (e.near = this._near(arrays, e));
    e.pinned = true;
    this._show(e);
    return () => {
      this._free(fresh);
      if (this.entries.get(key) !== e) return;
      e.near = old;
      e.pinned = false;
      this._show(e);
      this.last.x = Infinity;
    };
  }

  /** 按相机位置决定每个区块的细节；带一点滞后，避免在边界来回切换 */
  _sort(cam) {
    const S = this.chunkSize,
      d0 = this.lodDistance;
    this.last.copy(cam);
    this.queue.length = 0;
    for (const e of this.entries.values()) {
      const dx = (e.cx + 0.5) * S - cam.x,
        dz = (e.cz + 0.5) * S - cam.z;
      e.d = Math.hypot(dx, dz, Math.max(0, cam.y - 40) * 0.5);
      const lod = e.lod === 1 ? (e.d < d0 - 16 ? 0 : 1) : e.d > d0 + 16 ? 1 : 0;
      if (lod !== e.lod) {
        e.lod = lod;
        this._show(e);
      }
      if (lod === 0 && !e.near) this.queue.push(e);
      else if (e.near && !e.pinned && e.d > d0 + KEEP) {
        this._free(e.near);
        e.near = null;
      }
    }
    this.queue.sort((a, b) => b.d - a.d); // 从末尾取，最近的先做
  }

  /**
   * 每帧调用。近景分摊到多帧里做，每帧最多花 budget 毫秒（至少做一个）。
   * @param {THREE.Vector3} cam
   */
  updateLod(cam, budget = 4) {
    if (!this.world) return;
    if (this.last.distanceToSquared(cam) > 9) this._sort(cam);
    const t0 = performance.now();
    while (this.queue.length) {
      this._build(this.queue.pop());
      if (performance.now() - t0 > budget) break;
    }
    for (const r of this.regions) if (r.dirty) this._refresh(r);
  }

  /** 用于点选：只返回近景网格 */
  pickTargets() {
    const out = [];
    for (const e of this.entries.values()) if (e.lod === 0 && e.near) out.push(...e.near);
    return out;
  }

  clear() {
    for (const e of this.entries.values()) this._free(e.near);
    for (const r of this.regions) this._free(r.meshes.map((m) => m.mesh));
    this.entries.clear();
    this.regions.length = this.queue.length = 0;
    this.world = null;
  }

  stats() {
    let near = 0,
      triangles = 0;
    for (const e of this.entries.values())
      if (e.lod === 0 && e.near) {
        near++;
        for (const m of e.near) triangles += m.geometry.index.count / 3;
      }
    for (const r of this.regions)
      for (const { mesh } of r.meshes) for (const g of mesh.geometry.groups) triangles += g.count / 3;
    return { chunks: this.entries.size, near, pending: this.queue.length, triangles };
  }
}
