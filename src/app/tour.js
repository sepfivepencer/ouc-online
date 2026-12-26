// 游览：第三 / 第一人称角色 + 鸟瞰切换（头顶红色箭头标出自己） + 名称标签 + 小地图 + 校内搜索 + 截图 + 昼夜。
import * as THREE from 'three';
import { el, toast, hideToast } from './ui.js';
import { createPlayer } from './player.js';
import { createPlayerMarker } from './playerMarker.js';
import { createThirdPersonCamera } from './thirdPersonCamera.js';
import { createLabels } from './labels.js';
import { createMinimap } from './minimap.js';
import { createCampusSearch } from './campusSearch.js';
import { takeScreenshot } from './screenshot.js';
import { openAvatarEditor } from './avatarEditor.js';
import { loadAvatar } from './character/avatar.js';
import { isSolid } from '../engine/palette.js';
import { raycastVoxels } from '../engine/raycast.js';
import { createInterior } from '../interior/interior.js';
import { guessKind } from '../engine/scenery.js';
import { createWeatherPanel } from './weatherPanel.js';
import { createLiveWorld } from './liveWorld.js';
import { createTouchControls } from './touchControls.js';
import { isTouch } from './device.js';
import { STYLES } from './visualStyle.js';
import { findSpawn, scatter, startPoint, toPlace } from './spawn.js';
import { createGuest } from './guest.js';
import { buildShareUrl, sendLink } from './shareLink.js';
import { account } from './account.js';
import { createChatPanel } from './chatPanel.js';
import { createChatRoom, roomIdOf } from './chatRoom.js';
import { createCrowdView } from './crowdView.js';

/** 建筑朝向（度）：最长那条边的方向，折算到 -45~45 */
export function footprintHeading(footprint) {
  let best = 0,
    len = -1;
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l > len) {
      len = l;
      best = (Math.atan2(bz - az, bx - ax) * 180) / Math.PI;
    }
  });
  return best - Math.round(best / 90) * 90;
}

/**
 * @param {{onSwitchStyle?:()=>void, onLogin?:()=>void, resume?:ReturnType<Awaited<ReturnType<typeof startTour>>['snapshot']>, shared?:{avatar:object|null, place:object|null}|null}} [opts]
 *   onSwitchStyle：点了画风按钮；onLogin：没登录的人想在聊天室发言；resume：换画风后接着原来的位置、时间和天气；shared：从分享链接打开，朋友的角色站在里面
 */
export async function startTour(view, root, { onSwitchStyle, onLogin, resume, shared } = {}) {
  const { camera, controls, renderer, scene, result, campus } = view;
  const world = view.world;
  const player = createPlayer(scene, await loadAvatar());
  player.setWorld(world);
  // 鸟瞰时标出自己的位置和朝向
  const marker = createPlayerMarker(scene);
  const tpc = createThirdPersonCamera(camera, renderer.domElement);
  const hud = el('div', { class: 'tour-hud' });
  root.append(hud);
  const labels = createLabels(hud, camera);
  const searchHost = document.getElementById('topbar');
  const minimap = createMinimap(hud, {
    // 大地图双击传送（坐标单位：米）
    onTeleport: (mx, mz) => {
      exitBuilding(true);
      const vs = view.config.voxelSize;
      const spot = findSpawn(world, mx / vs, mz / vs, 40);
      if (mode !== 'walk') setMode('walk');
      player.teleport(spot.x, spot.z, null, 2);
      toast('已传送', 1500);
    },
    // 大地图打开时角色不动
    onOpenChange: (open) => {
      if (isTouch()) {
        searchHost.classList.toggle('hidden', open);
        hideToast();
      }
      player.setEnabled(!open && mode === 'walk');
      tpc.setEnabled(!open && mode === 'walk');
    },
  });
  minimap.setCampus(campus, view.config.voxelSize);

  // 标签和搜索用的建筑列表（方块坐标）
  const named = [
    ...result.buildings
      .filter((b) => b.name)
      .map((b) => ({
        name: b.name,
        x: (b.box.x0 + b.box.x1 + 1) / 2,
        z: (b.box.z0 + b.box.z1 + 1) / 2,
        top: b.top + 1,
        box: b.box,
      })),
    ...result.landmarks.map((l) => ({ name: l.name, x: l.anchor.x, z: l.anchor.z, top: l.box.y1, box: l.box })),
  ];
  const signs = [
    ...result.stops.map((q) => ({
      name: `🚌 ${q.name}`,
      x: q.x / view.config.voxelSize,
      z: q.z / view.config.voxelSize,
      top: q.y + 2.6,
    })),
    ...result.gates.map((q) => ({
      name: `⛩ ${q.name}`,
      x: q.x / view.config.voxelSize,
      z: q.z / view.config.voxelSize,
      top: 4,
    })),
  ];
  const guest = shared?.avatar ? createGuest(view, shared) : null;
  if (guest) signs.push(guest.label);
  labels.setItems(named.concat(signs));

  const search = createCampusSearch(searchHost, { onPick: (b) => goTo(b) });
  search.setItems(named);

  const start = guest?.meeting ?? scatter(world, startPoint(view));
  if (resume) player.teleport(resume.x, resume.z, resume.yaw, resume.y);
  else player.teleport(start.x, start.z, start.yaw, start.y);
  tpc.state.yaw = resume?.look ?? start.yaw + Math.PI + (guest ? 0.45 : 0); // 镜头在身后；有朋友时偏一点，免得被自己挡住
  view.chunks.updateLod(player.position, Infinity); // 趁加载面板还在，先把出生点周围的近景做完

  // ---- 进楼 ----
  const interior = createInterior(view);
  const footprints = new Map(campus.buildings.map((x) => [x.id, x.footprint]));
  const enterable = [
    ...result.landmarks.map((l) => ({
      id: l.id,
      name: l.name,
      kind: guessKind(l.name),
      box: l.box,
      heading: l.heading,
    })),
    ...result.buildings
      .filter((x) => x.cells >= 60)
      .map((x) => ({
        id: x.id,
        name: x.name,
        kind: x.kind,
        box: x.box,
        storey: x.storey,
        heading: footprintHeading(footprints.get(x.id)),
      })),
  ];
  const prompt = el('button', { class: 'enter-prompt hidden', type: 'button', onclick: () => useDoor() });
  hud.append(prompt);
  let nearby = null,
    promptTimer = 0,
    tagTimer = 0,
    wasFirstPerson = false;

  /** 玩家面前 3 格内有墙、而且在某栋楼的包围盒边上 */
  function findNearby() {
    const p = player.position;
    let wall = false;
    for (let dz = -3; dz <= 3 && !wall; dz++)
      for (let dx = -3; dx <= 3; dx++)
        if (isSolid(world.get(Math.floor(p.x) + dx, 2, Math.floor(p.z) + dz))) {
          wall = true;
          break;
        }
    if (!wall) return null;
    let best = null,
      bd = 3.5;
    for (const e of enterable) {
      const d = Math.hypot(
        Math.max(e.box.x0 - p.x, 0, p.x - e.box.x1 - 1),
        Math.max(e.box.z0 - p.z, 0, p.z - e.box.z1 - 1),
      );
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }
  function updatePrompt() {
    const cur = interior.current;
    const touch = isTouch();
    let text = '',
      quiet = false;
    if (touch && mode !== 'walk') text = '🚶 回到地面';
    else if (mode === 'walk' && !minimap.open && !interior.busy) {
      if (cur) {
        const p = player.position;
        nearby = null;
        quiet = !(Math.hypot(p.x - cur.entry.x, p.z - cur.entry.z) < 3.5 && p.y < 3);
        const leave = `🚪 离开${cur.name ? `「${cur.name}」` : ''}`;
        text = touch ? leave : quiet ? `${leave}（E）` : '按 E 出门';
      } else {
        nearby = findNearby();
        if (nearby) text = `${touch ? '🚪 ' : '按 E '}进入${nearby.name ? `「${nearby.name}」` : '这栋楼'}`;
      }
    }
    prompt.classList.toggle('quiet', quiet);
    prompt.textContent = text;
    prompt.classList.toggle('hidden', !text);
  }
  async function enterBuilding(b) {
    const from = { x: player.position.x, z: player.position.z };
    toast(`正在进入${b.name || '这栋楼'}…`, 1500);
    const plan = await interior.enter(b, from);
    if (!plan) {
      toast('这里太小，进不去');
      enterable.splice(enterable.indexOf(b), 1);
      return false;
    }
    player.setWorld(plan.world, { indoor: true });
    // 进门后朝最开阔的方向看
    let look = 0,
      reach = -1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const hit = raycastVoxels(
        plan.world,
        { x: plan.entry.x, y: 2.6, z: plan.entry.z },
        { x: Math.sin(a), y: 0, z: Math.cos(a) },
        40,
      );
      const d = hit?.dist ?? 40;
      if (d > reach) {
        reach = d;
        look = a;
      }
    }
    player.teleport(plan.entry.x, plan.entry.z, look, 2);
    wasFirstPerson = tpc.firstPerson;
    setFirstPerson(true); // 室内层高只有 3 米左右，第一人称看得更清楚
    tpc.state.yaw = player.yaw + Math.PI;
    labels.setVisible(false);
    toast(`${b.name || '室内'}：共 ${plan.levels.length} 层可以逛${plan.stair ? '，走楼梯上楼' : ''}`, 3000);
    return true;
  }
  /** stay：之后会马上传送，不用回到门口 */
  function exitBuilding(stay = false) {
    const c = interior.leave();
    if (!c) return;
    player.setWorld(world);
    if (!stay) {
      const spot = findSpawn(world, c.outside.x, c.outside.z, 12);
      player.teleport(spot.x, spot.z, Math.atan2(spot.x - c.entry.x, spot.z - c.entry.z), 2);
      tpc.state.yaw = player.yaw + Math.PI;
    }
    labels.setVisible(btnLabels.classList.contains('active'));
    if (!wasFirstPerson) setFirstPerson(false);
  }
  function useDoor() {
    if (interior.busy) return;
    if (mode !== 'walk') {
      if (isTouch()) setMode('walk');
    } else if (interior.current) exitBuilding();
    else if (nearby) enterBuilding(nearby);
    updatePrompt();
  }

  let mode = 'walk';
  function setMode(m) {
    if (m !== 'walk') exitBuilding();
    mode = m;
    const walk = m === 'walk';
    controls.enabled = !walk;
    tpc.setEnabled(walk);
    player.setEnabled(walk);
    hud.classList.toggle('bird', !walk);
    btnMode.textContent = walk ? '🦅 鸟瞰' : '🚶 漫步';
    player.object.visible = !(walk && tpc.firstPerson);
    marker.setVisible(!walk);
    touchControls.setVisible(walk);
    if (!walk) {
      const p = player.position;
      controls.target.set(p.x, p.y, p.z);
      camera.position.set(p.x + 80, p.y + 140, p.z + 140);
    }
  }

  function goTo(item) {
    exitBuilding(true);
    if (mode === 'walk') {
      // 走到建筑南面门口，面朝北
      const spot = findSpawn(world, item.x, item.box.z1 + 3, 40);
      player.teleport(spot.x, spot.z, Math.atan2(item.x - spot.x, item.z - spot.z), 2); // 从地面找落脚点，不会落到雨棚上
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
  const syncDay = () => {
    btnDay.textContent = view.env.sunDir.y < 0 ? '☀️ 白天' : '🌙 夜晚';
  };
  const btnDay = btn('🌙 夜晚', '切换白天 / 夜晚（N）', () => {
    view.env.setTime(view.env.sunDir.y < 0 ? 10 : 21);
    syncDay();
  });
  const weather = createWeatherPanel(hud, view.env, campus, { onTime: syncDay });
  const live = createLiveWorld(view, {
    onAir: weather.setAir,
    onBell: (text) => {
      if (!interior.busy) toast(text, 3000);
    },
  });
  weather.setFacts(live.lines);
  const btnCycle = btn('⏱ 时间流动', '昼夜循环（T）', () => {
    view.env.setCycle(!view.env.cycle);
    btnCycle.classList.toggle('active', view.env.cycle);
  });
  const btnBloom = btn('✨ 泛光', '后处理：泛光和色调映射', () => {
    view.post.setEnabled(!view.post.enabled);
    btnBloom.classList.toggle('active', view.post.enabled);
  });
  btnBloom.classList.toggle('active', view.post.enabled);
  const btnLabels = btn('🏷 标签', '显示 / 隐藏建筑名称', () => {
    labels.setVisible(!labels.visible);
    btnLabels.classList.toggle('active', labels.visible);
  });
  btnLabels.classList.add('active');
  const other = view.style === 'smooth' ? 'voxel' : 'smooth';
  const btnStyle = btn(`🎨 ${STYLES[other]}画风`, `换成${STYLES[other]}画风（要重新生成几秒钟）`, () =>
    onSwitchStyle?.(other),
  );
  const btnAvatar = btn('🧑 形象', '捏脸、换发型和衣服', () =>
    openAvatarEditor({ onChange: (a) => player.setAvatar(a) }),
  );
  const btnShot = btn('📷 截图', '保存截图（P）', () => takeScreenshot(view, campus.name));
  const btnShare = btn('🔗 分享', '生成链接，朋友打开就能看到你的角色站在这里', () => {
    const url = buildShareUrl({ schoolId: view.school.id, avatar: player.avatar, place: toPlace(view, standing()) });
    sendLink(url, `来${campus.name}看看我的角色`);
  });
  // 手机上按钮收进右上角菜单
  const tools = el(
    'div',
    { class: 'tool-row' },
    btnView,
    btnMode,
    btnMap,
    weather.button,
    btnDay,
    btnCycle,
    btnBloom,
    btnLabels,
    btnStyle,
    btnAvatar,
    btnShot,
    btnShare,
  );
  const btnMenu = el(
    'button',
    {
      class: 'btn menu-btn',
      type: 'button',
      'aria-label': '菜单',
      onclick: () => {
        const open = !tools.classList.contains('open');
        closeSheets();
        chat?.close();
        hideToast();
        tools.classList.toggle('open', open);
      },
    },
    '☰',
  );
  // 没配置账号接口时没有房间，也就没有聊天、看不到别人
  const roomUrl = account.roomUrl(roomIdOf(campus));
  const room = roomUrl && createChatRoom({ url: roomUrl });
  const chat =
    room &&
    createChatPanel(hud, {
      account,
      room,
      onLogin,
      onOpen: () => {
        if (isTouch()) closeSheets();
      },
    });
  const crowd =
    room &&
    createCrowdView(view, hud, {
      room,
      me: () => ({
        avatar: player.avatar,
        pose: interior.current
          ? null
          : {
              x: player.position.x,
              y: player.position.y,
              z: player.position.z,
              yaw: player.yaw,
              air: !player.body.onGround,
              sliding: player.low > 0.5,
            },
      }),
      onPick: (person) => chat.meet(person),
      isFriend: (id) => chat.isFriend(id),
    });
  const closeSheets = () => {
    tools.classList.remove('open');
    weather.close();
  };
  tools.addEventListener('click', () => tools.classList.remove('open'));
  const onCanvasDown = () => {
    if (!isTouch()) return;
    closeSheets();
    chat?.close();
  };
  renderer.domElement.addEventListener('pointerdown', onCanvasDown);
  searchHost.append(btnMenu);
  const touchControls = createTouchControls(hud, {
    onStick: (x, z) => player.setStick(x, z),
    onJump: () => player.jump(),
    onSlide: () => player.slide(),
    onRun: (on) => player.setRun(on),
  });
  hud.append(
    tools,
    el(
      'div',
      { class: 'help' },
      'WASD 移动 · 按住 Shift 加速跑 · 奔跑时 C 滑铲 · 空格 跳 · E 进出建筑 · 拖动鼠标 转视角 · 滚轮 远近 · V 第一人称 · B 鸟瞰 · M 地图 · 回车 聊天 · F3 开发者模式',
    ),
  );

  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'KeyM') {
      minimap.toggleBig();
      return;
    }
    if (minimap.open) return;
    if (e.code === 'KeyE') {
      if (!e.repeat) useDoor();
    } else if (e.code === 'Enter') {
      // 焦点在按钮上时，回车是按那个按钮
      if (chat && e.target === document.body) {
        e.preventDefault();
        chat.open();
      }
    } else if (e.code === 'KeyV') btnView.click();
    else if (e.code === 'KeyB') btnMode.click();
    else if (e.code === 'KeyN') btnDay.click();
    else if (e.code === 'KeyT') btnCycle.click();
    else if (e.code === 'KeyP') btnShot.click();
    else if (e.code === 'Slash') {
      e.preventDefault();
      search.focus();
    }
  };
  window.addEventListener('keydown', onKey);

  if (isTouch()) {
    // 手机上鸟瞰像看地图一样：单指平移，双指缩放和旋转
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    controls.screenSpacePanning = false;
    controls.minDistance = 20;
    controls.maxDistance = 1500;
    toast('左下角摇杆移动，拖动画面转视角，双指缩放', 6000);
  }
  if (guest && !resume) toast(`这是朋友捏的角色。点${isTouch() ? ' ☰ 里的' : ''}「🧑 形象」捏一个自己的`, 6000);

  setMode(resume?.mode ?? 'walk');
  if (resume) {
    weather.setMode(resume.weather.mode, true);
    weather.setSeason(resume.weather.season);
    view.env.setTime(resume.time);
    if (resume.cycle) btnCycle.click();
    if (resume.firstPerson) setFirstPerson(true);
  }
  // 在校园里登录后，换成云端的角色
  let signedIn = account.state.status === 'in';
  const unwatchAccount = account.onChange(async ({ status }) => {
    const now = status === 'in';
    if (now && !signedIn) player.setAvatar(await loadAvatar());
    signedIn = now;
  });
  const off = view.onFrame((dt) => {
    interior.update(player.position);
    live.update(dt, controls.target);
    guest?.update(dt);
    crowd?.update(dt, mode === 'walk' ? player.position : controls.target, !interior.current);
    if ((tagTimer -= dt) <= 0) {
      tagTimer = 0.4;
      labels.setTag(mode === 'walk' && !interior.current ? (live.birds?.nearest(player.position) ?? null) : null);
    }
    if ((promptTimer -= dt) <= 0) {
      promptTimer = 0.2;
      updatePrompt();
    }
    if (mode === 'walk') {
      player.update(dt, tpc.yaw);
      tpc.update(dt, player.position, world, player.sprint, player.low);
      controls.target.copy(player.position);
      labels.update(dt, player.position, 70, isTouch() ? 6 : 14);
    } else {
      player.update(dt, 0);
      labels.update(dt, controls.target, 220, isTouch() ? 12 : 24);
    }
    marker.update(dt, player.position, player.yaw, camera);
    minimap.update(
      mode === 'walk' ? player.position : controls.target,
      mode === 'walk'
        ? player.yaw
        : Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z),
    );
  });

  /** 自己站的位置；在室内时算在门口 */
  function standing() {
    const at = interior.current ? { ...interior.current.outside, y: 2 } : player.position;
    return { x: at.x, y: at.y, z: at.z, yaw: player.yaw };
  }

  return {
    player,
    goTo,
    setMode,
    setFirstPerson,
    minimap,
    interior,
    weather,
    live,
    useDoor,
    enterable,
    /** 站到指定的地方，第三人称。look、pitch：镜头朝哪边看（弧度，0 = 朝北）、仰俯（负数是抬头） */
    placeAt({ x, y, z, yaw }, { look, pitch }) {
      if (minimap.open) minimap.toggleBig();
      exitBuilding(true);
      setFirstPerson(false);
      player.teleport(x, z, yaw, y);
      Object.assign(tpc.state, { yaw: look, pitch });
    },
    /** 调到当地的几点（0-24），不流动 */
    setTime(hours) {
      if (view.env.cycle) btnCycle.click();
      view.env.setTime(hours);
      syncDay();
    },
    get mode() {
      return mode;
    },
    /** 换画风前记下位置、时间和天气 */
    snapshot() {
      const at = standing();
      return {
        ...at,
        y: at.y + 0.5,
        look: tpc.state.yaw,
        mode,
        firstPerson: tpc.firstPerson && !interior.current,
        time: view.env.time,
        cycle: view.env.cycle,
        weather: weather.choice,
      };
    },
    dispose() {
      off();
      unwatchAccount();
      crowd?.dispose();
      chat?.dispose();
      room?.dispose();
      window.removeEventListener('keydown', onKey);
      renderer.domElement.removeEventListener('pointerdown', onCanvasDown);
      interior.dispose();
      live.dispose();
      weather.dispose();
      touchControls.dispose();
      btnMenu.remove();
      guest?.dispose();
      player.dispose();
      marker.dispose();
      tpc.dispose();
      labels.dispose();
      minimap.dispose();
      search.dispose();
      hud.remove();
    },
  };
}
