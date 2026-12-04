// 建筑生成：按 style 查表建模，并加屋顶点缀与浮动标签。
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createMat, glassMat } from './materials.js';
import { STYLE_BUILDERS } from './registry.js';
import { buildBlock } from './styles/typologies.js';

/**
 * @param {THREE.Scene} scene
 * @param {object[]} buildings  campusData 中的 BUILDINGS
 * @param {(b: object) => void} onSelect  点击标签时回调
 */
export function buildCampus(scene, buildings, onSelect) {
  const interactiveMeshes = [];
  const labelObjects = [];
  const labelEls = new Map();
  const groups = new Map();

  function tagMesh(mesh, bData) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.building = bData;
    interactiveMeshes.push(mesh);
  }

  buildings.forEach((b) => {
    const group = new THREE.Group();
    group.position.set(b.x, 0, b.z);
    if (b.rotY) group.rotation.y = b.rotY;
    const mainMat = createMat(b.color);

    const build = STYLE_BUILDERS[b.style] || buildBlock;
    build(group, b, { mainMat, tagMesh });

    // 顶部玻璃天窗/女儿墙点缀
    if (b.h >= 20 && b.style !== 'dorm-cluster') {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.5, 1.8, b.d * 0.5), glassMat);
      trim.position.y = b.h + 0.8;
      group.add(trim);
    }

    // 浮动文字标签
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-label';
    labelDiv.textContent = b.name;
    labelEls.set(b.id, labelDiv);
    labelDiv.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelect(b);
    });
    const labelObj = new CSS2DObject(labelDiv);
    labelObj.position.set(0, b.h + 12, 0);
    group.add(labelObj);
    labelObjects.push(labelObj);

    scene.add(group);
    groups.set(b.id, group);
  });

  /** 在建筑标签上显示近期活动数（📌n），counts = { 建筑id: 数量 } */
  function setMarkers(counts) {
    for (const [id, el] of labelEls) {
      const n = counts[id] || 0;
      el.querySelector('.pin')?.remove();
      el.classList.toggle('has-events', n > 0);
      if (n > 0) {
        const pin = document.createElement('span');
        pin.className = 'pin';
        pin.textContent = `📌${n}`;
        el.appendChild(pin);
      }
    }
  }

  return { interactiveMeshes, labelObjects, groups, setMarkers };
}
