// 通用建筑体型：回字形合院、U 形、H 形、宿舍组团、默认方盒。
import * as THREE from 'three';
import { createMat, roofTileMat } from '../materials.js';

export function buildCourtyard(group, b, { mainMat, tagMesh }) {
  // 回字形合院
  const t = 14;
  const h = b.h;
  const parts = [
    [b.w, h, t, 0, h / 2, -b.d / 2 + t / 2],
    [b.w, h, t, 0, h / 2, b.d / 2 - t / 2],
    [t, h, b.d - 2 * t, -b.w / 2 + t / 2, h / 2, 0],
    [t, h, b.d - 2 * t, b.w / 2 - t / 2, h / 2, 0]
  ];
  parts.forEach(([pw, ph, pd, px, py, pz]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mainMat);
    m.position.set(px, py, pz);
    tagMesh(m, b);
    group.add(m);
  });
}

export function buildUShape(group, b, { mainMat, tagMesh }) {
  const t = 14;
  const h = b.h;
  const parts = [
    [b.w, h, t, 0, h / 2, -b.d / 2 + t / 2],
    [t, h, b.d - t, -b.w / 2 + t / 2, h / 2, t / 2],
    [t, h, b.d - t, b.w / 2 - t / 2, h / 2, t / 2]
  ];
  parts.forEach(([pw, ph, pd, px, py, pz]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mainMat);
    m.position.set(px, py, pz);
    tagMesh(m, b);
    group.add(m);
  });
}

export function buildHShape(group, b, { mainMat, tagMesh }) {
  const t = 14;
  const h = b.h;
  const parts = [
    [b.w - 2 * t, h * 0.85, t, 0, (h * 0.85) / 2, 0],
    [t, h, b.d, -b.w / 2 + t / 2, h / 2, 0],
    [t, h, b.d, b.w / 2 - t / 2, h / 2, 0]
  ];
  parts.forEach(([pw, ph, pd, px, py, pz]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mainMat);
    m.position.set(px, py, pz);
    tagMesh(m, b);
    group.add(m);
  });
}

export function buildDormCluster(group, b, { mainMat, tagMesh }) {
  // 多排宿舍楼组团（欧式红瓦或现代板楼）
  const rows = 3;
  const rowSpacing = b.d / rows;
  for (let i = 0; i < rows; i++) {
    const rz = -b.d / 2 + rowSpacing * (i + 0.5);
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.9, b.h, rowSpacing * 0.55), mainMat);
    body.position.set(0, b.h / 2, rz);
    tagMesh(body, b);
    group.add(body);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(b.w * 0.92, 3, rowSpacing * 0.58),
      b.name.includes('望海') || b.name.includes('听海') || b.name.includes('观海') ? roofTileMat : createMat(0x64748b)
    );
    roof.position.set(0, b.h + 1.5, rz);
    tagMesh(roof, b);
    group.add(roof);
  }
}

export function buildBlock(group, b, { mainMat, tagMesh }) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), mainMat);
  box.position.y = b.h / 2;
  tagMesh(box, b);
  group.add(box);
}
