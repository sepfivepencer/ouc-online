// 听海餐厅精细化模型。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildTinghaiCanteen(group, b, { tagMesh }) {
  // 听海餐厅（对应 IMG_2265.PNG）：首层架空灰石柱廊 + 二层深古铜色竖向格栅悬挑体量
  const greyStone = createMat(0xcbd5e1, 0.65, 0.08);
  const bronzeMat = createMat(0x5c4033, 0.4, 0.45);
  const goldMat = createMat(0xd97706, 0.3, 0.75);

  // 首层内退玻璃与灰石核心
  const groundCore = new THREE.Mesh(new THREE.BoxGeometry(b.w - 8, 6.2, b.d - 8), greyStone);
  groundCore.position.y = 3.1;
  tagMesh(groundCore, b);
  group.add(groundCore);

  // 首层外围立柱
  for (let px = -b.w / 2 + 3; px <= b.w / 2 - 3; px += 9) {
    [-b.d / 2 + 2, b.d / 2 - 2].forEach((pz) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 6.2, 1.5), greyStone);
      pillar.position.set(px, 3.1, pz);
      tagMesh(pillar, b);
      group.add(pillar);
    });
  }

  // 二层悬挑深古铜色主体 + 四周密集竖向格栅
  const upperBox = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 6.2, b.d), bronzeMat);
  upperBox.position.y = 6.2 + (b.h - 6.2) / 2;
  tagMesh(upperBox, b);
  group.add(upperBox);

  for (let fx = -b.w / 2 + 1; fx <= b.w / 2 - 1; fx += 2.2) {
    [-b.d / 2 - 0.35, b.d / 2 + 0.35].forEach((fz) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, b.h - 6.4, 0.7), createMat(0x3f2a20, 0.35, 0.5));
      fin.position.set(fx, 6.2 + (b.h - 6.2) / 2, fz);
      group.add(fin);
    });
  }
  for (let fz = -b.d / 2 + 1; fz <= b.d / 2 - 1; fz += 2.2) {
    [-b.w / 2 - 0.35, b.w / 2 + 0.35].forEach((fx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.7, b.h - 6.4, 0.45), createMat(0x3f2a20, 0.35, 0.5));
      fin.position.set(fx, 6.2 + (b.h - 6.2) / 2, fz);
      group.add(fin);
    });
  }

  // 正立面金色招牌线条
  const signBar = new THREE.Mesh(new THREE.BoxGeometry(14, 1.4, 0.3), goldMat);
  signBar.position.set(-4, 9.5, b.d / 2 + 0.8);
  group.add(signBar);
}
