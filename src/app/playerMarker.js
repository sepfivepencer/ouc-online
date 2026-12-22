// 鸟瞰时的「我在这里」标识：角色头顶一个红色箭头（指向角色朝向）+ 地面脉冲圈 + 竖线。
// 永远画在最上层（不被楼挡、不受雾影响），大小随镜头距离缩放，所以远近都看得清。
import * as THREE from 'three';

const RED = 0xff2a2a;
/** 箭头在屏幕上大约占的比例：尺寸 = 镜头距离 × SCALE */
const SCALE = 0.036;
const MIN_SIZE = 1.2;

/** 平放在 XZ 平面上的箭头形状，尖端朝 +z（和角色 yaw = 0 的朝向一致），中心在原点 */
export function arrowShape() {
  const s = new THREE.Shape();
  // 在 (x, y) 平面画，之后绕 x 轴转到地面上：shape 的 +y → 世界 +z
  s.moveTo(0, 1.6);
  s.lineTo(1.25, 0);
  s.lineTo(0.45, 0);
  s.lineTo(0.45, -1.2);
  s.lineTo(-0.45, -1.2);
  s.lineTo(-0.45, 0);
  s.lineTo(-1.25, 0);
  s.closePath();
  return s;
}

/** 标识尺寸：随镜头距离线性变化，近处不小于 MIN_SIZE */
export function markerSize(cameraDistance) {
  return Math.max(MIN_SIZE, cameraDistance * SCALE);
}

function overlayMaterial(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
}

export function createPlayerMarker(scene) {
  const root = new THREE.Group();
  root.name = 'player-marker';
  root.visible = false;

  // 箭头：白色描边在下，红色填充在上
  const arrowGroup = new THREE.Group();
  const shapeGeo = new THREE.ShapeGeometry(arrowShape());
  shapeGeo.rotateX(Math.PI / 2); // shape 的 +y → 世界 +z，法线朝上
  const outlineGeo = shapeGeo.clone();
  outlineGeo.scale(1.28, 1, 1.22);
  outlineGeo.translate(0, 0, -0.05);
  const outline = new THREE.Mesh(outlineGeo, overlayMaterial(0xffffff));
  const fill = new THREE.Mesh(shapeGeo, overlayMaterial(RED));
  outline.renderOrder = 1000;
  fill.renderOrder = 1001;
  arrowGroup.add(outline, fill);

  // 地面脉冲圈
  const ringGeo = new THREE.RingGeometry(0.75, 1, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = overlayMaterial(RED, 0.8);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 999;
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.35, 24).rotateX(-Math.PI / 2), overlayMaterial(RED, 0.9));
  dot.renderOrder = 999;

  // 箭头到角色的竖线
  const stemGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]);
  const stemMat = new THREE.LineBasicMaterial({
    color: RED,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const stem = new THREE.Line(stemGeo, stemMat);
  stem.renderOrder = 999;

  root.add(ring, dot, stem, arrowGroup);
  for (const o of [root, arrowGroup, outline, fill, ring, dot, stem]) o.frustumCulled = false;
  scene.add(root);

  let time = 0;
  return {
    object: root,
    get visible() {
      return root.visible;
    },
    setVisible(v) {
      root.visible = v;
    },
    /**
     * @param {number} dt
     * @param {THREE.Vector3} position 角色脚底
     * @param {number} yaw 角色朝向（0 = +z）
     * @param {THREE.Camera} camera
     */
    update(dt, position, yaw, camera) {
      if (!root.visible) return;
      time += dt;
      const size = markerSize(camera.position.distanceTo(position));
      root.position.copy(position);
      // 箭头悬在头顶上方，轻轻上下浮动
      const lift = 1.9 + size * 1.6 + Math.sin(time * 3) * size * 0.18;
      arrowGroup.position.set(0, lift, 0);
      arrowGroup.rotation.y = yaw;
      arrowGroup.scale.setScalar(size);
      stem.scale.set(1, lift, 1);
      // 脉冲圈：从小到大扩散并淡出，循环
      const p = (time * 0.8) % 1;
      ring.position.y = dot.position.y = 0.05;
      ring.scale.setScalar(size * (0.6 + p * 1.6));
      ringMat.opacity = 0.85 * (1 - p);
      dot.scale.setScalar(size);
    },
    dispose() {
      scene.remove(root);
      for (const m of [outline, fill, ring, dot]) {
        m.geometry.dispose();
        m.material.dispose();
      }
      stemGeo.dispose();
      stemMat.dispose();
    },
  };
}
