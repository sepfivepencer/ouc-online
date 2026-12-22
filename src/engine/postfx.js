// 可选后处理：轻微泛光 + ACES 色调映射。关闭时直接渲染（色调映射由渲染器完成）。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export function createPostFX(renderer, scene, camera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const size = new THREE.Vector2();
  // 第一次用到泛光时才建缓冲区：手机默认不开，省下几十 MB 显存
  let composer = null, bloom = null;
  const create = () => {
    renderer.getSize(size);
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.25, 0.4, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  };
  let enabled = true;
  return {
    get enabled() { return enabled; },
    setEnabled(v) { enabled = v; },
    setPixelRatio(r) { composer?.setPixelRatio(r); },
    setSize(w, h) { composer?.setSize(w, h); bloom?.resolution.set(w / 2, h / 2); },
    /** night: 0-1，夜里泛光更明显 */
    render(night = 0) {
      if (!enabled) { renderer.render(scene, camera); return; }
      if (!composer) create();
      bloom.strength = 0.18 + night * 0.7;
      bloom.threshold = 0.92 - night * 0.35;
      composer.render();
    },
    dispose() { composer?.dispose(); }
  };
}
