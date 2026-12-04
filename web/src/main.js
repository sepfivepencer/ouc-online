// 入口：带进度地依次组装舞台、环境、建筑、界面与交互。
import * as THREE from 'three';
import './styles/style.css';
import './styles/community.css';
import { BUILDINGS } from './data/campusData.js';
import { createStage, HOME_VIEW, homeCameraPosition } from './core/stage.js';
import { createCameraFlight } from './core/cameraFlight.js';
import { setupPicking } from './core/picking.js';
import { readBuildingId, writeBuildingId } from './core/deepLink.js';
import { buildEnvironment } from './world/environment.js';
import { buildCampus } from './buildings/index.js';
import { createLoadingOverlay } from './ui/loading.js';
import { createPanel } from './ui/panel.js';
import { setupToolbar } from './ui/toolbar.js';
import { startCommunity } from './community/index.js';

async function init() {
  const loading = createLoadingOverlay(5);

  const stage = await loading.step('初始化渲染器…', () =>
    createStage(document.getElementById('canvas-container')));
  const { scene, camera, renderer, labelRenderer, controls } = stage;
  const flight = createCameraFlight(camera, controls);

  let panel;
  function focusBuilding(b) {
    panel.showBuilding(b);
    flight.flyToBuilding(b);
    writeBuildingId(b.id);
  }

  await loading.step('生成海域、水系与路网…', () => buildEnvironment(scene));
  const campus = await loading.step(`生成 ${BUILDINGS.length} 座校园建筑…`, () =>
    buildCampus(scene, BUILDINGS, focusBuilding));

  await loading.step('加载界面…', () => {
    panel = createPanel(BUILDINGS, {
      onSelect: focusBuilding,
      onClose: () => writeBuildingId(null),
      onCardResize: (px) => stage.setBottomInset(px),
      onEnterLibrary: (b) => flight.flyTo(
        new THREE.Vector3(b.x, 22, b.z - 6),
        new THREE.Vector3(b.x, 12, b.z + 22)
      )
    });
    setupToolbar({
      ...stage,
      labelObjects: campus.labelObjects,
      onResetCamera: () => flight.flyTo(HOME_VIEW.target, homeCameraPosition())
    });
    setupPicking({
      renderer,
      camera,
      meshes: campus.interactiveMeshes,
      onPick: focusBuilding,
      onPointerDown: () => flight.cancel()
    });
  });

  const renderFrame = () => {
    flight.update();
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };

  // 首帧会编译着色器，是最耗时的一步，放在进度层还在的时候做
  await loading.step('编译着色器、渲染首帧…', () => renderFrame());
  renderer.setAnimationLoop(renderFrame);
  // 开发模式下暴露调试句柄（打包后的线上版本不包含）
  if (import.meta.env.DEV) window.__ouc = { stage, flight, renderFrame };
  await loading.finish();

  // ?b=<id> 直达
  const target = BUILDINGS.find((b) => b.id === readBuildingId());
  if (target) focusBuilding(target);
  else if (readBuildingId()) writeBuildingId(null);

  // 右上角社区功能：地点即 3D 建筑，“传送”即飞到该建筑
  startCommunity({
    places: BUILDINGS,
    teleport: (id) => { const b = BUILDINGS.find((x) => x.id === id); if (b) focusBuilding(b); },
    setMarkers: campus.setMarkers,
    getPos: () => ({ x: Math.round(controls.target.x), y: Math.round(controls.target.z) })
  });
}

init().catch((err) => {
  document.getElementById('loading-text').textContent = '加载失败，请刷新重试';
  console.error(err);
});
