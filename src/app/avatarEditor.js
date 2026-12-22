// 捏脸面板：左边实时 3D 预览（可拖动旋转，切换待机 / 走 / 跑），右边按分类选脸、头发、衣服、配饰。改动立即生效并保存。
import * as THREE from 'three';
import { el } from './ui.js';
import { createCharacter, animateCharacter } from './character/model.js';
import { account } from './account.js';
import { CHOICES, COLORS, PRESETS, loadAvatar, normalizeAvatar, randomAvatar, saveAvatar } from './character/avatar.js';

/** 分类：每行是 [字段, 标题]；view 决定预览和缩略图看脸还是全身 */
const TABS = [
  { id: 'preset', name: '预设', view: 'full' },
  {
    id: 'face',
    name: '脸',
    view: 'head',
    rows: [
      ['skin', '肤色'],
      ['mouth', '嘴'],
      ['eyeColor', '眼睛'],
      ['brows', '眉毛'],
    ],
    flags: [
      ['lashes', '睫毛'],
      ['blush', '腮红'],
    ],
  },
  {
    id: 'hair',
    name: '头发',
    view: 'head',
    rows: [
      ['hair', '发型'],
      ['hairColor', '发色'],
    ],
  },
  {
    id: 'clothes',
    name: '衣服',
    view: 'full',
    rows: [
      ['top', '上衣'],
      ['topColor', '上衣颜色'],
      ['bottom', '下装'],
      ['bottomColor', '下装颜色'],
      ['shoeColor', '鞋子颜色'],
    ],
  },
  {
    id: 'extra',
    name: '配饰',
    view: 'head',
    rows: [
      ['hat', '头上'],
      ['hatColor', '颜色'],
      ['glasses', '眼镜'],
      ['bag', '书包'],
      ['bagColor', '书包颜色'],
    ],
  },
];
const SHOTS = { head: { y: 1.57, dist: 2.5 }, full: { y: 0.96, dist: 5.1 }, back: { y: 1.05, dist: 3.6 } };
const MOTIONS = [
  ['idle', '待机', 0],
  ['walk', '走', 4.3],
  ['run', '跑', 14],
];

function studio(w, h, pixelRatio) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#c9b8a8', 2.1));
  const key = new THREE.DirectionalLight('#fff6ea', 1.9),
    rim = new THREE.DirectionalLight('#cfe2ff', 1.1);
  key.position.set(1.6, 2.6, 3.2);
  rim.position.set(-2.5, 2, -2.5);
  scene.add(key, rim);
  const cam = new THREE.PerspectiveCamera(24, w / h, 0.1, 20);
  const aim = ({ y, dist }) => {
    cam.position.set(0, y + dist * 0.06, dist);
    cam.lookAt(0, y, 0);
  };
  return {
    renderer,
    scene,
    cam,
    aim,
    dispose() {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** 左侧预览 */
function createPreview(container) {
  const s = studio(280, 380, Math.min(window.devicePixelRatio, 2));
  container.append(s.renderer.domElement);
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 40),
    new THREE.MeshBasicMaterial({ color: '#1d2b3a', transparent: true, opacity: 0.16 }),
  );
  floor.rotation.x = -Math.PI / 2;
  s.scene.add(floor);
  const shot = { ...SHOTS.full },
    clock = new THREE.Clock();
  let want = SHOTS.full,
    ch = null,
    yaw = 0.35,
    speed = 0,
    time = 0,
    drag = null;
  const dom = s.renderer.domElement;
  const fit = new ResizeObserver(([e]) => {
    const { width: w, height: h } = e.contentRect;
    if (!w || !h) return;
    s.renderer.setSize(w, h);
    s.cam.aspect = w / h;
    s.cam.updateProjectionMatrix();
  });
  fit.observe(container);
  dom.addEventListener('pointerdown', (e) => {
    drag = e.clientX;
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (drag != null) {
      yaw += (e.clientX - drag) * 0.012;
      drag = e.clientX;
    }
  });
  for (const n of ['pointerup', 'pointercancel'])
    dom.addEventListener(n, () => {
      drag = null;
    });
  s.renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1),
      k = 1 - Math.exp(-dt * 7);
    time += dt;
    shot.y += (want.y - shot.y) * k;
    shot.dist += (want.dist - shot.dist) * k;
    s.aim(shot);
    if (ch) {
      ch.root.rotation.y = yaw;
      animateCharacter(ch, { speed, onGround: true, time }, dt);
    }
    s.renderer.render(s.scene, s.cam);
  });
  return {
    show(avatar) {
      const next = createCharacter(avatar);
      if (ch) {
        for (const k of ['phase', 'move', 'run', 'blink']) next[k] = ch[k];
        s.scene.remove(ch.root);
        ch.dispose();
      }
      ch = next;
      s.scene.add(ch.root);
    },
    look(view) {
      want = SHOTS[view];
    },
    setSpeed(v) {
      speed = v;
    },
    dispose() {
      fit.disconnect();
      s.renderer.setAnimationLoop(null);
      ch?.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      s.dispose();
    },
  };
}

/** 选项缩略图：排队一张张画，不卡界面；切换分类时丢掉没画完的 */
function createThumbnails() {
  const s = studio(88, 88, 2);
  let queue = [],
    timer = 0;
  const step = () => {
    timer = 0;
    const job = queue.shift();
    if (!job) return;
    const ch = createCharacter(job.avatar);
    ch.root.rotation.y = job.view === 'back' ? Math.PI - 0.5 : 0.3;
    s.scene.add(ch.root);
    s.aim(SHOTS[job.view]);
    s.renderer.render(s.scene, s.cam);
    job.canvas.getContext('2d').clearRect(0, 0, 176, 176);
    job.canvas.getContext('2d').drawImage(s.renderer.domElement, 0, 0, 176, 176);
    s.scene.remove(ch.root);
    ch.dispose();
    if (queue.length) timer = setTimeout(step);
  };
  return {
    clear() {
      queue = [];
    },
    draw(canvas, avatar, view) {
      queue.push({ canvas, avatar, view });
      timer ||= setTimeout(step);
    },
    dispose() {
      queue = [];
      clearTimeout(timer);
      s.dispose();
    },
  };
}

/** @param {{onChange?:(avatar:object)=>void}} opts */
export async function openAvatarEditor({ onChange } = {}) {
  if (document.querySelector('.avatar-modal')) return;
  let avatar = await loadAvatar(),
    tab = TABS[0],
    recolor = 0;
  const backdrop = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: 'modal avatar-modal', role: 'dialog', 'aria-label': '我的形象' });
  backdrop.append(box);
  document.body.append(backdrop);
  const stage = el('div', { class: 'avatar-stage' });
  const preview = createPreview(stage),
    thumbs = createThumbnails();
  const panel = el('div', { class: 'avatar-panel' });

  const close = () => {
    clearTimeout(recolor);
    preview.dispose();
    thumbs.dispose();
    backdrop.remove();
    window.removeEventListener('keydown', onEsc, true);
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  window.addEventListener('keydown', onEsc, true);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  function apply(next) {
    avatar = normalizeAvatar(next);
    preview.show(avatar);
    saveAvatar(avatar);
    account.avatarChanged(avatar);
    onChange?.(avatar);
    sync();
  }
  const viewOf = (key) => (key === 'bag' ? 'back' : ['top', 'bottom', 'preset'].includes(key) ? 'full' : 'head');
  /** 更新选中状态；颜色变了要重画缩略图，稍等一下免得连点时反复画 */
  function sync() {
    for (const n of panel.querySelectorAll('[data-key]')) {
      const on = String(avatar[n.dataset.key]) === n.dataset.value;
      n.setAttribute('aria-pressed', n.dataset.flag ? String(avatar[n.dataset.key]) : String(on));
    }
    clearTimeout(recolor);
    recolor = setTimeout(paint, 250);
  }
  function paint() {
    thumbs.clear();
    for (const c of panel.querySelectorAll('canvas[data-key]')) {
      const { key, option } = c.dataset;
      if (key !== 'preset') thumbs.draw(c, { ...avatar, [key]: option }, viewOf(key));
    }
  }
  const tile = (key, option, name, onclick) => {
    const canvas = el('canvas', { width: 176, height: 176, 'data-key': key, 'data-option': option });
    return el(
      'button',
      {
        type: 'button',
        class: 'avatar-tile',
        title: name,
        ...(key === 'preset' ? {} : { 'data-key': key, 'data-value': option }),
        onclick,
      },
      canvas,
      el('span', {}, name),
    );
  };
  const row = (key, title) =>
    el(
      'section',
      {},
      el('h3', {}, title),
      CHOICES[key]
        ? el(
            'div',
            { class: 'avatar-tiles' },
            CHOICES[key].map(([v, name]) => tile(key, v, name, () => apply({ ...avatar, [key]: v }))),
          )
        : el(
            'div',
            { class: 'avatar-swatches' },
            COLORS[key].map((c, i) =>
              el('button', {
                type: 'button',
                class: 'avatar-swatch',
                style: `--c:${c}`,
                'aria-label': `${title} ${i + 1}`,
                'data-key': key,
                'data-value': c,
                onclick: () => apply({ ...avatar, [key]: c }),
              }),
            ),
          ),
    );

  function render() {
    preview.look(tab.view);
    for (const n of tabs.children) n.setAttribute('aria-selected', String(n.dataset.tab === tab.id));
    panel.replaceChildren();
    panel.scrollTop = 0;
    if (tab.id === 'preset') {
      thumbs.clear();
      panel.append(
        el(
          'div',
          { class: 'avatar-tiles big' },
          PRESETS.map((p) => tile('preset', p.id, p.name, () => apply(p))),
        ),
      );
      panel.querySelectorAll('canvas').forEach((c, i) => thumbs.draw(c, PRESETS[i], 'head'));
      return;
    }
    panel.append(...tab.rows.map(([k, title]) => row(k, title)));
    if (tab.flags)
      panel.append(
        el(
          'div',
          { class: 'avatar-flags' },
          tab.flags.map(([k, name]) =>
            el(
              'button',
              {
                type: 'button',
                class: 'btn',
                'data-key': k,
                'data-flag': '1',
                onclick: () => apply({ ...avatar, [k]: !avatar[k] }),
              },
              name,
            ),
          ),
        ),
      );
    sync();
    clearTimeout(recolor);
    paint();
  }
  const tabs = el(
    'div',
    { class: 'avatar-tabs', role: 'tablist' },
    TABS.map((t) =>
      el(
        'button',
        {
          type: 'button',
          role: 'tab',
          'data-tab': t.id,
          onclick: () => {
            tab = t;
            render();
          },
        },
        t.name,
      ),
    ),
  );
  const motions = el(
    'div',
    { class: 'avatar-motions' },
    MOTIONS.map(([id, name, v]) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(id === 'idle'),
          onclick: (e) => {
            preview.setSpeed(v);
            if (v) preview.look('full');
            else preview.look(tab.view);
            for (const n of motions.children) n.setAttribute('aria-pressed', String(n === e.currentTarget));
          },
        },
        name,
      ),
    ),
  );

  box.append(
    el(
      'header',
      { class: 'modal-head' },
      el('h2', {}, '我的形象'),
      el(
        'div',
        { class: 'avatar-actions' },
        el('button', { class: 'btn', type: 'button', onclick: () => apply(randomAvatar()) }, '🎲 随机'),
        el('button', { class: 'btn primary', type: 'button', onclick: close }, '完成'),
      ),
    ),
    el(
      'div',
      { class: 'avatar-body' },
      el('div', { class: 'avatar-left' }, stage, motions),
      el('div', { class: 'avatar-right' }, tabs, panel),
    ),
  );
  preview.show(avatar);
  render();
}
