// 游览：第三 / 第一人称角色 + 鸟瞰切换（头顶红色箭头标出自己） + 名称标签 + 小地图 + 校内搜索 + 截图 + 昼夜。
import * as THREE from 'three';
import { el, toast } from './ui.js';
import { createPlayer } from './player.js';
import { createPlayerMarker } from './playerMarker.js';
import { createThirdPersonCamera } from './thirdPersonCamera.js';
import { createLabels } from './labels.js';
import { createMinimap } from './minimap.js';
import { createCampusSearch } from './campusSearch.js';
import { takeScreenshot } from './screenshot.js';
import { openSkinManager } from './skinManager.js';
import { loadSkin, getActiveSkinId } from './character/skins.js';
import { standHeight, collides } from '../engine/physics.js';
import { typeName } from '../engine/palette.js';

/** 找一个适合出生的位置：从 (x, z) 向外螺旋，优先路面和铺装 */
export function findSpawn(world, x0, z0, maxR = 120) {
  let fallback = null;
  for (let r = 0; r <= maxR; r += 2) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.floor(x0 + Math.cos(a) * r) + 0.5, z = Math.floor(z0 + Math.sin(a) * r) + 0.5;
      if (world.get(Math.floor(x), 1, Math.floor(z))) continue;
      const t = typeName(world.get(Math.floor(x), 0, Math.floor(z)));
      if (t === 'road' || t === 'paving') return { x, z };
      if (!fallback && t === 'grass') fallback = { x, z };
    }
  }
  return fallback || { x: x0, z: z0 };
}

export async function startTour(view, root) {
  const { camera, controls, renderer, scene, result, campus } = view;
  const world = view.world;
  const skin = await loadSkin(await getActiveSkinId());
  const player = createPlayer(scene, skin);
  player.setWorld(world);
  // 鸟瞰时标出自己的位置和朝向
  const marker = createPlayerMarker(scene);
  const tpc = createThirdPersonCamera(camera, renderer.domElement);
  const hud = el('div', { class: 'tour-hud' });
  root.append(hud);
  const labels = createLabels(hud, camera);
  const minimap = createMinimap(hud, {
    // 大地图双击传送（坐标单位：米）
    onTeleport: (mx, mz) => {
      const vs = view.config.voxelSize;
      const spot = findSpawn(world, mx / vs, mz / vs, 40);
      if (mode !== 'walk') setMode('walk');
      player.teleport(spot.x, spot.z);
      toast('已传送', 1500);
    },
    // 大地图打开时角色不动
    onOpenChange: (open) => { player.setEnabled(!open && mode === 'walk'); tpc.setEnabled(!open && mode === 'walk'); }
  });
  minimap.setCampus(campus, view.config.voxelSize);

  // 标签和搜索用的建筑列表（方块坐标）
  const named = [
    ...result.buildings.filter((b) => b.name).map((b) => ({ name: b.name, x: (b.box.x0 + b.box.x1 + 1) / 2, z: (b.box.z0 + b.box.z1 + 1) / 2, top: b.top + 1, box: b.box })),
    ...result.landmarks.map((l) => ({ name: l.name, x: l.anchor.x, z: l.anchor.z, top: l.box.y1, box: l.box }))
  ];
  labels.setItems(named);

  const searchHost = document.getElementById('topbar');
  const search = createCampusSearch(searchHost, { onPick: (b) => goTo(b) });
  search.setItems(named);

  // 出生点：有地标就站在第一个地标正前方，否则校园中心附近的路上
  const lm = result.landmarks[0];
  const b = result.bounds;
  const start = lm ? findSpawn(world, lm.anchor.x, lm.box.z1 + 4) : findSpawn(world, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
  player.teleport(start.x, start.z, Math.PI);
  tpc.state.yaw = 0;

  let mode = 'walk';
  function setMode(m) {
    mode = m;
    const walk = m === 'walk';
    controls.enabled = !walk;
    tpc.setEnabled(walk);
    player.setEnabled(walk);
    btnMode.textContent = walk ? '🦅 鸟瞰' : '🚶 漫步';
    player.object.visible = !(walk && tpc.firstPerson);
    marker.setVisible(!walk);
    if (!walk) {
      const p = player.position;
      controls.target.set(p.x, p.y, p.z);
      camera.position.set(p.x + 80, p.y + 140, p.z + 140);
    }
  }

  function goTo(item) {
    if (mode === 'walk') {
      // 走到建筑南面门口，面朝北
      const spot = findSpawn(world, item.x, item.box.z1 + 3, 40);
      player.teleport(spot.x, spot.z, Math.atan2(item.x - spot.x, item.z - spot.z));
      tpc.state.yaw = player.yaw + Math.PI;
    } else {
      controls.target.set(item.x, item.top / 2, item.z);
      camera.position.set(item.x + 60, item.top + 90, item.z + 90);
    }
    toast(`已到达：${item.name}`, 2000);
  }

  const btn = (label, title, onclick) => el('button', { class: 'btn', type: 'button', title, onclick }, label);
  const btnMode = btn('🦅 鸟瞰', '切换漫步 / 鸟瞰（B）', () => setMode(mode === 'walk' ? 'bird' : 'walk'));
  const btnView = btn('👁 第一人称', '切换第一 / 第三人称（V）', () => setFirstPerson(!tpc.firstPerson));
  function setFirstPerson(v) {
    tpc.setFirstPerson(v);
    if (mode !== 'walk') setMode('walk');
    player.object.visible = !v;
    btnView.textContent = v ? '🧍 第三人称' : '👁 第一人称';
  }
  const btnMap = btn('🗺 地图', '打开大地图（M）', () => minimap.toggleBig());
  const btnDay = btn('🌙 夜晚', '切换白天 / 夜晚（N）', () => {
    view.env.setTime(view.env.night > 0.5 ? 10 : 21);
    btnDay.textContent = view.env.night > 0.5 ? '☀️ 白天' : '🌙 夜晚';
  });
  const btnCycle = btn('⏱ 时间流动', '昼夜循环（T）', () => {
    view.env.setCycle(!view.env.cycle);
    btnCycle.classList.toggle('active', view.env.cycle);
  });
  const btnBloom = btn('✨ 泛光', '后处理：泛光和色调映射', () => {
    view.post.setEnabled(!view.post.enabled);
    btnBloom.classList.toggle('active', view.post.enabled);
  });
  btnBloom.classList.add('active');
  const btnLabels = btn('🏷 标签', '显示 / 隐藏建筑名称', () => { labels.setVisible(!labels.visible); btnLabels.classList.toggle('active', labels.visible); });
  btnLabels.classList.add('active');
  const btnSkin = btn('👕 皮肤', '方块角色皮肤', () => openSkinManager({ onChange: (s) => player.setSkin(s) }));
  const btnShot = btn('📷 截图', '保存截图（P）', () => takeScreenshot(view, campus.name));
  hud.append(
    el('div', { class: 'tool-row' }, btnView, btnMode, btnMap, btnDay, btnCycle, btnBloom, btnLabels, btnSkin, btnShot),
    el('div', { class: 'help' }, 'WASD 移动 · Shift 跑 · 空格 跳 · 拖动鼠标 转视角 · 滚轮 远近 · V 第一人称 · B 鸟瞰 · M 地图 · F3 开发者模式')
  );

  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'KeyM') { minimap.toggleBig(); return; }
    if (minimap.open) return;
    if (e.code === 'KeyV') btnView.click();
    else if (e.code === 'KeyB') btnMode.click();
    else if (e.code === 'KeyN') btnDay.click();
    else if (e.code === 'KeyT') btnCycle.click();
    else if (e.code === 'KeyP') btnShot.click();
    else if (e.code === 'Slash') { e.preventDefault(); search.focus(); }
  };
  window.addEventListener('keydown', onKey);

  setMode('walk');
  const off = view.onFrame((dt) => {
    if (mode === 'walk') {
      player.update(dt, tpc.yaw);
      tpc.update(dt, player.position, world);
      controls.target.copy(player.position);
      labels.update(dt, player.position, 70);
    } else {
      player.update(dt, 0);
      labels.update(dt, controls.target, 220, 24);
    }
    marker.update(dt, player.position, player.yaw, camera);
    minimap.update(mode === 'walk' ? player.position : controls.target, mode === 'walk' ? player.yaw : Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z));
  });

  return {
    player, goTo, setMode, setFirstPerson, minimap,
    get mode() { return mode; },
    dispose() {
      off();
      window.removeEventListener('keydown', onKey);
      player.dispose(); marker.dispose(); tpc.dispose(); labels.dispose(); minimap.dispose(); search.dispose();
      hud.remove();
    }
  };
}
