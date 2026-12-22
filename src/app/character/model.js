// 方块角色模型：头、身体、双臂、双腿 6 个部件 + 外层叠加层；材质用 64×64 皮肤贴图。
import * as THREE from 'three';
import { partsFor, boxFaces } from './skinLayout.js';

export const PX = 1.8 / 32; // 角色高 1.8 米 = 32 像素

function boxGeometry(size, uv, inflate = 0) {
  const [w, h, d] = size;
  const g = new THREE.BoxGeometry((w + inflate * 2) * PX, (h + inflate * 2) * PX, (d + inflate * 2) * PX);
  const faces = boxFaces(uv, size);
  const attr = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    const [x0, y0, x1, y1] = faces[f];
    // BoxGeometry 每个面 4 个顶点：左上、右上、左下、右下（从外面看）
    const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
    for (let k = 0; k < 4; k++) attr.setXY(f * 4 + k, pts[k][0] / 64, 1 - pts[k][1] / 64);
  }
  attr.needsUpdate = true;
  return g;
}

/**
 * @param {THREE.Texture} texture 64×64 皮肤
 * @param {boolean} slim
 */
export function createCharacter(texture, slim = false) {
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  const inner = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, alphaTest: 0.5 });
  const outer = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, alphaTest: 0.5, side: THREE.DoubleSide });
  const root = new THREE.Group();
  root.name = 'character';
  const parts = {};
  for (const p of partsFor(slim)) {
    const pivot = new THREE.Group();
    pivot.name = p.name;
    pivot.position.set(p.pivot[0] * PX, p.pivot[1] * PX, p.pivot[2] * PX);
    const base = new THREE.Mesh(boxGeometry(p.size, p.uv), inner);
    base.position.set(p.offset[0] * PX, p.offset[1] * PX, p.offset[2] * PX);
    base.castShadow = true;
    pivot.add(base);
    if (p.overlayUv) {
      const layer = new THREE.Mesh(boxGeometry(p.size, p.overlayUv, p.name === 'head' ? 0.5 : 0.25), outer);
      layer.position.copy(base.position);
      layer.castShadow = false;
      pivot.add(layer);
    }
    root.add(pivot);
    parts[p.name] = pivot;
  }
  return {
    root, parts, slim,
    setTexture(t) {
      t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
      inner.map = t; outer.map = t; inner.needsUpdate = outer.needsUpdate = true;
    },
    dispose() {
      root.traverse((o) => o.geometry?.dispose());
      inner.dispose(); outer.dispose();
    }
  };
}

/**
 * 程序动画：走、跑、跳、待机。state: { speed (m/s), onGround, time }
 */
export function animateCharacter(ch, state, dt) {
  const p = ch.parts;
  ch._phase = (ch._phase || 0) + dt * Math.min(state.speed, 11) * 2.2;
  ch._blend = THREE.MathUtils.lerp(ch._blend || 0, Math.min(state.speed / 4, 1.6), 1 - Math.exp(-dt * 10));
  const swing = Math.sin(ch._phase) * 0.75 * ch._blend;
  const t = state.time;
  const idle = Math.sin(t * 1.8) * 0.04;
  if (!state.onGround) {
    // 跳跃：手臂微微张开，腿一前一后
    p.rightArm.rotation.set(-0.5, 0, -0.35);
    p.leftArm.rotation.set(-0.5, 0, 0.35);
    p.rightLeg.rotation.x = 0.45;
    p.leftLeg.rotation.x = -0.25;
  } else {
    p.rightArm.rotation.set(swing, 0, -0.05 - idle);
    p.leftArm.rotation.set(-swing, 0, 0.05 + idle);
    p.rightLeg.rotation.x = -swing;
    p.leftLeg.rotation.x = swing;
  }
  p.body.rotation.x = ch._blend > 1.1 ? (state.speed > 10 ? -0.22 : -0.12) : 0; // 跑步时身体前倾
  p.head.rotation.y = Math.sin(t * 0.5) * 0.08 * (1 - Math.min(ch._blend, 1));
  ch.root.position.y = state.onGround ? Math.abs(Math.sin(ch._phase)) * 0.05 * ch._blend : 0;
}
