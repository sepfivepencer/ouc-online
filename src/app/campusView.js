// 校园 3D 视图（任务 3.5 版本：主线程生成世界 + 地标 + 开发者模式；任务 4 换成 Worker 和正式材质）
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildWorld } from '../engine/buildWorld.js';
import { meshChunk } from '../engine/mesher.js';
import { ChunkMeshes } from '../engine/chunkMeshes.js';
import { createProjection } from '../data/projection.js';
import { loadLandmarksFor } from '../landmarks/loader.js';
import { createDevMode } from './devMode.js';

export function createCampusView(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9cbe8');
  scene.fog = new THREE.Fog('#a9cbe8', 300, 1400);
  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.5, 4000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.48;

  scene.add(new THREE.HemisphereLight('#dfeeff', '#5b6b4a', 1.1));
  const sun = new THREE.DirectionalLight('#fff3dc', 1.8);
  sun.position.set(-0.5, 1, 0.35);
  scene.add(sun);

  const materials = {
    opaque: new THREE.MeshLambertMaterial({ vertexColors: true }),
    transparent: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false })
  };
  const chunks = new ChunkMeshes(scene, materials, 32);
  const dev = createDevMode({ scene, camera, dom: renderer.domElement, pickTargets: () => chunks.group.children });

  const onResize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', onResize);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  return {
    renderer, scene, camera, controls, dev,
    /** 生成并显示一所学校（含地标） */
    async load(campus) {
      chunks.clear();
      const t0 = performance.now();
      const { landmarks, warnings } = await loadLandmarksFor(campus);
      const result = buildWorld(campus, { landmarks });
      for (const w of [...warnings, ...result.warnings]) console.warn(w);
      for (const lm of result.landmarks) {
        console.info(`[地标] ${lm.name}：锚点 (${lm.anchor.x.toFixed(1)}, ${lm.anchor.z.toFixed(1)})，heading ${lm.heading}°，${lm.blockCount} 块`);
      }
      if (result.cleared.length) console.info(`[地标] 清除了 ${result.cleared.length} 栋自动生成的建筑：`, result.cleared.map((c) => c.name || c.id).join('、'));
      const { world, bounds } = result;
      for (const c of world.chunks.values()) chunks.set(`${c.cx},${c.cz}`, c.cx, c.cz, meshChunk(world, c));
      const w = bounds.x1 - bounds.x0, d = bounds.z1 - bounds.z0;
      const cx = (bounds.x0 + bounds.x1) / 2, cz = (bounds.z0 + bounds.z1) / 2;
      controls.target.set(cx, 0, cz);
      camera.position.set(cx - w * 0.15, Math.max(w, d) * 0.55, cz + d * 0.6);
      sun.target.position.set(cx, 0, cz);
      dev.setContext({ campus, projection: createProjection(campus.origin), result });
      console.info(`[voxel] ${world.chunks.size} 个区块，${chunks.triangleCount} 个三角形，${Math.round(performance.now() - t0)} ms`);
      return result;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      dev.dispose();
      chunks.clear();
      renderer.dispose();
      container.replaceChildren();
    }
  };
}
