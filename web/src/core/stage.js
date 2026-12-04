// 渲染基础：场景、相机、WebGL/CSS2D 渲染器、轨道控制器、灯光。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';

export const HOME_VIEW = {
  target: new THREE.Vector3(20, 0, -20),
  camera: new THREE.Vector3(160, 560, 680)
};

/** 全景机位：竖屏时视野变窄，把相机沿视线拉远，让整个校园仍能放进画面 */
export function homeCameraPosition(aspect = window.innerWidth / window.innerHeight) {
  const pullBack = THREE.MathUtils.clamp(0.75 / aspect, 1, 1.7);
  return HOME_VIEW.camera.clone().sub(HOME_VIEW.target).multiplyScalar(pullBack).add(HOME_VIEW.target);
}

// 触屏/小屏设备：降低阴影贴图和像素比，保证帧率
export const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;

export function createStage(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b192c);
  scene.fog = new THREE.FogExp2(0x0b192c, 0.00042);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 5000);
  camera.position.copy(homeCameraPosition());

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, IS_TOUCH ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
  Object.assign(labelRenderer.domElement.style, {
    position: 'fixed', top: '0', left: '0', pointerEvents: 'none', zIndex: '5'
  });
  document.body.appendChild(labelRenderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = 6;
  controls.maxDistance = 1600;
  controls.target.copy(HOME_VIEW.target);
  // 触屏：单指旋转，双指捏合缩放 + 平移（OrbitControls 默认即如此，这里显式写出便于调整）
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.rotateSpeed = IS_TOUCH ? 0.7 : 1;

  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
  sunLight.position.set(420, 520, 320);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.setScalar(IS_TOUCH ? 1024 : 2048);
  sunLight.shadow.camera.near = 50;
  sunLight.shadow.camera.far = 2000;
  const d = 850;
  Object.assign(sunLight.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // 底部被遮挡的高度（手机上的详情弹层）。用视口偏移把画面中心上移到可见区域中间。
  let bottomInset = 0;
  function applyViewOffset() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (bottomInset > 0) camera.setViewOffset(w, h, 0, bottomInset / 2, w, h);
    else camera.clearViewOffset();
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    applyViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
  });

  function setBottomInset(px) {
    bottomInset = px;
    applyViewOffset();
    camera.updateProjectionMatrix();
  }

  return { scene, camera, renderer, labelRenderer, controls, hemiLight, sunLight, setBottomInset };
}
