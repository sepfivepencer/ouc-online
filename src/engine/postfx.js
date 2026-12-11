// 可选后处理：轻微泛光 + ACES 色调映射。关闭时直接渲染（色调映射由渲染器完成）。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export function createPostFX(renderer, scene, camera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.25, 0.4, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let enabled = true;
  return {
    bloom,
    get enabled() { return enabled; },
    setEnabled(v) { enabled = v; },
    setSize(w, h) { composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2); },
    /** night: 0-1，夜里泛光更明显 */
    render(night = 0) {
      if (!enabled) { renderer.render(scene, camera); return; }
      bloom.strength = 0.18 + night * 0.7;
      bloom.threshold = 0.92 - night * 0.35;
      composer.render();
    },
    dispose() { composer.dispose(); }
  };
}
