// 细腻画风的场景：把 Worker 算好的平滑模型变成 Three.js 网格，处理进楼时的显示切换。
import * as THREE from 'three';
import { createSmoothMaterial } from './material.js';
import { createTreeField } from './trees.js';
import { meshVolume } from './volume.js';
import { MeshBuilder } from './builder.js';
import { LAYERS } from './ground.js';
import { smoothGeometry } from './geometry.js';

/** @param {{simple?:boolean, treeRadius?:number}} [opts] simple：手机用的省电材质；treeRadius：画完整树木的半径（米） */
export function createSmoothCampus(parent, shared, materials, model, { simple = false, treeRadius } = {}) {
  const root = new THREE.Group();
  root.name = 'smooth-campus';
  parent.add(root);
  const picks = [],
    owned = [],
    landmarks = new Map();
  const add = (arrays, material, { to = root, shadow = true, pick = false, order = 0 } = {}) => {
    if (!arrays) return null;
    const m = new THREE.Mesh(smoothGeometry(arrays), material);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.renderOrder = order;
    to.add(m);
    if (pick) picks.push(m);
    owned.push(m.geometry);
    return m;
  };
  for (const a of model.buildings) add(a, materials.opaque, { pick: true });

  // 地面层都在同一平面：越靠下的层深度偏移越大；从上往下画，被盖住的像素不用算
  const top = LAYERS.length + 1;
  const offsets = LAYERS.map((_, i) => createSmoothMaterial(shared, { offset: top - i, roughness: 0.95, simple }));
  LAYERS.forEach((k, i) => add(model.ground[k], offsets[i], { shadow: false, order: top - i }));
  const lmGround = createSmoothMaterial(shared, { offset: 1, roughness: 0.95, simple });
  const indoors = [
    createSmoothMaterial(shared, { sheltered: true, simple }),
    createSmoothMaterial(shared, { sheltered: true, simple, transparent: true, opacity: 0.72, roughness: 0.15 }),
  ];
  owned.push(...offsets, lmGround, ...indoors);

  for (const l of model.landmarks) {
    const g = new THREE.Group();
    g.position.set(l.x, l.y, l.z);
    g.rotation.y = (-l.heading * Math.PI) / 180;
    g.scale.setScalar(l.scale);
    root.add(g);
    const body = add(l.opaque, materials.opaque, { to: g, pick: true });
    const clear = add(l.clear, materials.transparent, { to: g, shadow: false });
    add(l.ground, lmGround, { to: g, shadow: false, order: 1 });
    landmarks.set(l.id, [body, clear].filter(Boolean));
  }

  if (model.shade) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(model.shade.position, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(model.shade.alpha, 1));
    g.setIndex(new THREE.BufferAttribute(model.shade.index, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.03, 0.05, 0.09, vA * vA * 0.42); }',
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 20;
    root.add(mesh);
    owned.push(g, m);
  }
  let trees = null;

  let inside = null;
  return {
    root,
    get trees() {
      return trees;
    },
    /** 种树：校园里的 + 校园外的（外围地形生成后才知道高度） */
    plant(extra = []) {
      trees?.dispose();
      trees = createTreeField(root, shared, model.trees.concat(extra), { nearRadius: treeRadius });
    },
    pickTargets: () => picks,
    update(focus, camera) {
      trees?.update(focus, camera);
    },
    /**
     * 进楼：藏起这栋楼的平滑外壳，换成按室内布局改过的方块（同样做磨圆处理）。返回还原函数。
     * @param {string} id 建筑或地标 id @param {import('../engine/world.js').World} world 已经改好的世界
     * @param {{x0:number,z0:number,x1:number,z1:number}} box
     * @param {(x:number,z:number)=>boolean} belongs 这一列是不是这栋楼的
     */
    enter(id, world, box, belongs) {
      const hidden = landmarks.get(id) ?? [];
      for (const m of hidden) m.visible = false;
      shared.uHide.value = model.ids[id] ?? -1;
      const W = box.x1 - box.x0 + 1,
        D = box.z1 - box.z0 + 1;
      let H = 1;
      for (let z = box.z0; z <= box.z1; z++)
        for (let x = box.x0; x <= box.x1; x++) if (belongs(x, z)) H = Math.max(H, world.surfaceY(x, z) + 1);
      const data = new Uint8Array(W * D * H);
      for (let y = 0; y < H; y++)
        for (let z = 0; z < D; z++)
          for (let x = 0; x < W; x++)
            if (belongs(box.x0 + x, box.z0 + z)) data[(y * D + z) * W + x] = world.get(box.x0 + x, y, box.z0 + z);
      const opaque = new MeshBuilder(),
        clear = new MeshBuilder();
      meshVolume({ W, H, D, data }, { opaque, clear }, { origin: [box.x0, 0.02, box.z0], roofs: false, recess: false });
      inside = new THREE.Group();
      root.add(inside);
      const made = [opaque, clear].map((b, i) => {
        const a = b.finish();
        if (!a) return null;
        const m = new THREE.Mesh(smoothGeometry(a), indoors[i]);
        m.castShadow = i === 0;
        m.receiveShadow = true;
        if (i === 1) m.renderOrder = 21;
        inside.add(m);
        return m;
      });
      return () => {
        shared.uHide.value = -1;
        for (const m of hidden) m.visible = true;
        for (const m of made) m?.geometry.dispose();
        root.remove(inside);
        inside = null;
      };
    },
    stats() {
      let triangles = 0,
        meshes = 0;
      root.traverseVisible((m) => {
        if (m.isMesh) {
          meshes++;
          triangles += (m.geometry.index.count / 3) * (m.isInstancedMesh ? m.count : 1);
        }
      });
      return { chunks: model.buildings.length, meshes, triangles };
    },
    dispose() {
      trees?.dispose();
      for (const o of owned) o.dispose();
      root.removeFromParent();
    },
  };
}
