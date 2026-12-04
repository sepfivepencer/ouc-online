// 地形环境：海域、陆地基底、山海景观水系、沙滩、路网、行道树。
import * as THREE from 'three';
import { ROADS, MAP_WIDTH, MAP_HEIGHT } from '../data/campusData.js';

export function buildEnvironment(scene) {
  // 海域
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(5000, 5000),
    new THREE.MeshStandardMaterial({ color: 0x074b78, roughness: 0.22, metalness: 0.35 })
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -2.5;
  ocean.receiveShadow = true;
  scene.add(ocean);

  // 校园陆地基底
  const baseGround = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_WIDTH, MAP_HEIGHT),
    new THREE.MeshStandardMaterial({ color: 0x162b26, roughness: 0.9, metalness: 0.04 })
  );
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = -0.5;
  baseGround.receiveShadow = true;
  scene.add(baseGround);

  // 山海景观水系廊道（贯穿东西）
  const canal = new THREE.Mesh(
    new THREE.BoxGeometry(1020, 1.2, 22),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9, roughness: 0.18, metalness: 0.4, transparent: true, opacity: 0.86
    })
  );
  canal.position.set(-40, 0.2, -135);
  scene.add(canal);

  // 东侧滨海沙滩
  const beach = new THREE.Mesh(
    new THREE.BoxGeometry(42, 0.8, MAP_HEIGHT),
    new THREE.MeshStandardMaterial({ color: 0xd6c38d, roughness: 0.92 })
  );
  beach.position.set(440, -0.3, 0);
  beach.receiveShadow = true;
  scene.add(beach);

  // 卫星图校准路网
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
  ROADS.forEach((r) => {
    const [x1, z1] = r.pts[0];
    const [x2, z2] = r.pts[1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    const road = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.45, len), roadMat);
    road.position.set((x1 + x2) / 2, 0.18, (z1 + z2) / 2);
    road.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    road.receiveShadow = true;
    scene.add(road);
  });

  buildTrees(scene);
}

// 沿山海景观通廊及道路的行道树（InstancedMesh）
function buildTrees(scene) {
  const positions = [];
  for (let x = -520; x <= 420; x += 38) positions.push([x, -118], [x, -152]);
  for (let z = -340; z <= 320; z += 45) positions.push([-85, z], [105, z]);

  const trees = new THREE.InstancedMesh(
    new THREE.ConeGeometry(4.5, 13, 6),
    new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.9 }),
    positions.length
  );
  const dummy = new THREE.Object3D();
  positions.forEach(([tx, tz], idx) => {
    dummy.position.set(tx, 6.5, tz);
    dummy.scale.setScalar(0.85 + (idx % 3) * 0.2);
    dummy.updateMatrix();
    trees.setMatrixAt(idx, dummy.matrix);
  });
  trees.castShadow = true;
  scene.add(trees);
}
