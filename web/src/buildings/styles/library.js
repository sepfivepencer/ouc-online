// 学习综合体（图书馆）精细化模型。
import * as THREE from 'three';
import { createMat } from '../materials.js';

export function buildLibrary(group, b, { tagMesh }) {
  // 学习综合体（图书馆）精细化建模：多层退台基座 + 大台阶 + 嵌套门框 + 竖向石材百叶 + 室内悬空木船中庭
  const stoneMat = createMat(0xd6d9de, 0.55, 0.08);
  const darkStoneMat = createMat(0x94a3b8, 0.6, 0.1);
  const woodMat = createMat(0xb47b44, 0.55, 0.08);
  const steelMat = createMat(0x334155, 0.35, 0.65);

  // 1) 双层退台基座 + 东侧正门大台阶
  const podium1 = new THREE.Mesh(new THREE.BoxGeometry(b.w, 3.5, b.d), darkStoneMat);
  podium1.position.y = 1.75;
  tagMesh(podium1, b);
  group.add(podium1);

  const podium2 = new THREE.Mesh(new THREE.BoxGeometry(b.w - 6, 3.5, b.d - 8), stoneMat);
  podium2.position.y = 5.25;
  tagMesh(podium2, b);
  group.add(podium2);

  for (let s = 0; s < 5; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(26, 0.7, 1.8), stoneMat);
    step.position.set(0, 0.35 + s * 0.7, b.d / 2 - 1 - s * 1.4);
    group.add(step);
  }

  // 2) 左右对称侧翼楼 + 立面竖向窗肋
  [-38, 38].forEach((ox) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(26, b.h * 0.65, b.d * 0.72), stoneMat);
    wing.position.set(ox, 7 + (b.h * 0.65) / 2, -2);
    tagMesh(wing, b);
    group.add(wing);
    for (let i = -3; i <= 3; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.9, b.h * 0.55, 1.4), darkStoneMat);
      fin.position.set(ox + i * 3.2, 7 + (b.h * 0.65) / 2, b.d * 0.36 - 1.5);
      group.add(fin);
    }
  });

  // 3) 中央主楼：左右实墙 + 四层套嵌式门字形立面框 + 竖向石材百叶
  const cW = 54, cH = b.h - 7, cD = 54;
  [-21, 21].forEach((sx) => {
    const sidePier = new THREE.Mesh(new THREE.BoxGeometry(12, cH, cD), stoneMat);
    sidePier.position.set(sx, 7 + cH / 2, 0);
    tagMesh(sidePier, b);
    group.add(sidePier);
    for (let k = -2; k <= 2; k++) {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(0.8, cH - 2, 1.2), darkStoneMat);
      louver.position.set(sx + k * 2.1, 7 + cH / 2, cD / 2 + 0.4);
      group.add(louver);
    }
  });
  const topLintel = new THREE.Mesh(new THREE.BoxGeometry(cW, 4.5, cD), stoneMat);
  topLintel.position.set(0, 7 + cH - 2.25, 0);
  tagMesh(topLintel, b);
  group.add(topLintel);

  // 套嵌门框（前立面与后立面）
  [0, 1, 2].forEach((layer) => {
    const fw = 30 - layer * 5.2;
    const fh = cH - 4 - layer * 3.4;
    const fz = cD / 2 - 1.5 - layer * 2.2;
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(fw, 1.8, 1.8), stoneMat);
    barTop.position.set(0, 7 + fh, fz);
    const barL = new THREE.Mesh(new THREE.BoxGeometry(1.8, fh, 1.8), stoneMat);
    barL.position.set(-fw / 2 + 0.9, 7 + fh / 2, fz);
    const barR = new THREE.Mesh(new THREE.BoxGeometry(1.8, fh, 1.8), stoneMat);
    barR.position.set(fw / 2 - 0.9, 7 + fh / 2, fz);
    [barTop, barL, barR].forEach((m) => { tagMesh(m, b); group.add(m); });
  });

  // 4) 中庭透明玻璃幕墙与采光天窗
  const frontGlass = new THREE.Mesh(
    new THREE.BoxGeometry(17, cH - 11, 0.8),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.32 })
  );
  frontGlass.position.set(0, 7 + (cH - 11) / 2, cD / 2 - 7);
  group.add(frontGlass);

  const skyLightRoof = new THREE.Mesh(
    new THREE.BoxGeometry(29, 0.8, cD - 4),
    new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.15, transparent: true, opacity: 0.45 })
  );
  skyLightRoof.position.set(0, 7 + cH - 4.6, 0);
  group.add(skyLightRoof);

  // 5) 中庭内部精模：“将一艘船装进图书馆”
  const atriumFloor = new THREE.Mesh(new THREE.BoxGeometry(28, 0.6, cD - 8), createMat(0xf1f5f9, 0.35));
  atriumFloor.position.set(0, 7.2, 0);
  group.add(atriumFloor);

  // 内部多层退台走廊 + 木质大台阶 + 蓝色闸机
  [13, 19, 25].forEach((ty) => {
    [-12.5, 12.5].forEach((tx) => {
      const gallery = new THREE.Mesh(new THREE.BoxGeometry(4, 0.7, cD - 12), stoneMat);
      gallery.position.set(tx, ty, 0);
      group.add(gallery);
    });
  });
  [-9.5, 9.5].forEach((sx) => {
    const stair = new THREE.Mesh(new THREE.BoxGeometry(4.5, 5.5, 14), woodMat);
    stair.position.set(sx, 10, 4);
    stair.rotation.x = 0.35;
    group.add(stair);
  });
  for (let g = -5; g <= 5; g++) {
    if (g === 0) continue;
    const gatePost = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.5, 1.8), steelMat);
    gatePost.position.set(g * 1.9, 8.2, 16);
    group.add(gatePost);
  }

  // 悬空木质龙骨船体
  const hullGeo = new THREE.SphereGeometry(7.2, 24, 16);
  hullGeo.scale(0.95, 0.75, 2.9);
  const hull = new THREE.Mesh(hullGeo, woodMat);
  hull.position.set(0, 26, 0);
  tagMesh(hull, b);
  group.add(hull);

  // 船体外部木质肋骨环与钢梁悬吊
  for (let r = -12; r <= 12; r += 3) {
    const radius = Math.max(2.2, 6.8 * Math.sqrt(Math.max(0.05, 1 - (r / 19) ** 2)));
    const rib = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.22, 8, 24), createMat(0x78350f, 0.6));
    rib.scale.set(0.96, 0.76, 1);
    rib.position.set(0, 26, r);
    group.add(rib);
  }
  [-6, 6].forEach((bz) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(30, 1.1, 1.2), steelMat);
    beam.position.set(0, 27.5, bz);
    group.add(beam);
  });
}
