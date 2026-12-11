// 校园 3D 视图（任务 3 版本：主线程体素化 + 顶点色，鸟瞰相机）
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { voxelizeCampus } from '../engine/voxelize.js';
import { meshChunk } from '../engine/mesher.js';
import { ChunkMeshes } from '../engine/chunkMeshes.js';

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

  const onResize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', onResize);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  return {
    renderer, scene, camera, controls,
    /** 体素化并显示一所学校 */
    load(campus) {
      chunks.clear();
      const t0 = performance.now();
      const { world, bounds } = voxelizeCampus(campus);
      for (const c of world.chunks.values()) chunks.set(`${c.cx},${c.cz}`, c.cx, c.cz, meshChunk(world, c));
      const w = bounds.x1 - bounds.x0, d = bounds.z1 - bounds.z0;
      const cx = (bounds.x0 + bounds.x1) / 2, cz = (bounds.z0 + bounds.z1) / 2;
      controls.target.set(cx, 0, cz);
      camera.position.set(cx - w * 0.15, Math.max(w, d) * 0.55, cz + d * 0.6);
      sun.target.position.set(cx, 0, cz);
      console.info(`[voxel] ${world.chunks.size} 个区块，${chunks.triangleCount} 个三角形，${Math.round(performance.now() - t0)} ms`);
      return { world, bounds };
    },
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      chunks.clear();
      renderer.dispose();
      container.replaceChildren();
    }
  };
}
