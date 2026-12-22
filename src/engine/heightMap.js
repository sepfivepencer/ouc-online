// 角色周围的“屋顶高度图”：每格记录最高方块的顶面。雨雪粒子用它判断头顶有没有遮挡，溅起的水花落在正确的高度。
import * as THREE from 'three';

export const SIZE = 128;

export function createHeightMap() {
  const data = new Uint8Array(SIZE * SIZE);
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  const origin = new THREE.Vector2(1e9, 1e9);
  let world = null;
  return {
    texture: tex,
    origin,
    setWorld(w) {
      world = w;
      origin.set(1e9, 1e9);
    },
    invalidate() {
      origin.set(1e9, 1e9);
    },
    /** 离开中心 16 格以上才重算 */
    update(x, z) {
      if (!world) return;
      if (Math.abs(x - origin.x - SIZE / 2) < 16 && Math.abs(z - origin.y - SIZE / 2) < 16) return;
      origin.set(Math.floor(x) - SIZE / 2, Math.floor(z) - SIZE / 2);
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++) {
          data[j * SIZE + i] = Math.min(255, world.surfaceY(origin.x + i, origin.y + j) + 1);
        }
      tex.needsUpdate = true;
    },
    dispose() {
      tex.dispose();
    },
  };
}
