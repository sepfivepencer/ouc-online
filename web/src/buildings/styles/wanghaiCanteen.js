// 望海餐厅精细化模型。
import * as THREE from 'three';
import { createMat, glassMat, roofTileMat } from '../materials.js';

export function buildWanghaiCanteen(group, b, { tagMesh }) {
  // 望海餐厅（对应 IMG_2264.PNG）：新古典三角形山花 + 六根方柱廊 + 拱形玻璃大门 + 红瓦坡屋顶
  const creamMat = createMat(0xe8e0cf, 0.6, 0.05);
  const taupeMat = createMat(0xa89f91, 0.65, 0.05);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(b.w + 4, 2.2, b.d + 4), taupeMat);
  plinth.position.y = 1.1;
  tagMesh(plinth, b);
  group.add(plinth);

  const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 4, b.d - 4), creamMat);
  body.position.set(0, 2.2 + (b.h - 4) / 2, -1);
  tagMesh(body, b);
  group.add(body);

  // 六根方形立柱 + 入口拱形玻璃门
  [-18, -11, -5, 5, 11, 18].forEach((cx) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(2.1, b.h - 4, 2.2), taupeMat);
    col.position.set(cx, 2.2 + (b.h - 4) / 2, b.d / 2 - 0.5);
    tagMesh(col, b);
    group.add(col);
  });
  const archDoor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 9.5, 0.8), glassMat);
  archDoor.position.set(0, 7, b.d / 2 - 2.6);
  group.add(archDoor);
  const archTop = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.8, 16, 1, false, 0, Math.PI), glassMat);
  archTop.rotation.x = Math.PI / 2;
  archTop.rotation.z = Math.PI;
  archTop.position.set(0, 11.7, b.d / 2 - 2.6);
  group.add(archTop);

  // 三角形山花（Pediment）
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-22, 0);
  pedShape.lineTo(22, 0);
  pedShape.lineTo(0, 5.2);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 3.5, bevelEnabled: false });
  const ped = new THREE.Mesh(pedGeo, creamMat);
  ped.position.set(0, b.h - 1.8, b.d / 2 - 3.2);
  tagMesh(ped, b);
  group.add(ped);

  // 红瓦坡屋顶
  const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.62, 5.5, 4), roofTileMat);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, b.d / b.w);
  roof.position.set(0, b.h + 1, -1);
  tagMesh(roof, b);
  group.add(roof);
}
