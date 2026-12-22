// 开发者模式（F3）：点击建筑查看中心经纬度、朝向、占地尺寸；显示地标放置结果、对齐框和被清除的建筑；
// 「复制为地标配置」生成一条可以直接粘贴进 manifest.json 的记录。
import * as THREE from 'three';
import { el } from './ui.js';
import { pointInRing, minAreaRect } from '../data/geometry.js';

/**
 * @param {{scene:THREE.Scene, camera:THREE.Camera, dom:HTMLElement, pickTargets:()=>THREE.Object3D[]}} view
 */
export function createDevMode(view) {
  let ctx = null; // { campus, projection, result }
  let enabled = false;
  const helpers = new THREE.Group();
  helpers.name = 'dev-helpers';
  helpers.visible = false;
  view.scene.add(helpers);
  const selection = new THREE.Group();
  view.scene.add(selection);

  const panel = el('aside', { class: 'dev-panel hidden', 'aria-label': '开发者模式' });
  document.body.append(panel);

  const lineMat = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
  const MAT = {
    landmark: lineMat('#22d3ee'),
    cleared: lineMat('#ef4444'),
    anchor: lineMat('#facc15'),
    pick: lineMat('#a3e635'),
  };

  function outline(points2d, y, mat, closed = true) {
    const pts = points2d.map(([x, z]) => new THREE.Vector3(x, y, z));
    if (closed) pts.push(pts[0].clone());
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    line.renderOrder = 10;
    return line;
  }
  function box(x0, y0, z0, x1, y1, z1, mat) {
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0));
    const l = new THREE.LineSegments(g, mat);
    l.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    l.renderOrder = 10;
    return l;
  }

  function rebuildHelpers() {
    helpers.clear();
    if (!ctx) return;
    const s = ctx.result.config.voxelSize;
    for (const lm of ctx.result.landmarks) {
      // 旋转后的对齐框（地面一圈 + 顶面一圈 + 竖线）
      helpers.add(outline(lm.corners, 0.15, MAT.landmark));
      helpers.add(outline(lm.corners, lm.box.y1 + 1, MAT.landmark));
      lm.corners.forEach(([x, z]) => {
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, 0, z),
          new THREE.Vector3(x, lm.box.y1 + 1, z),
        ]);
        helpers.add(new THREE.Line(g, MAT.landmark));
      });
      // 锚点
      helpers.add(
        box(lm.anchor.x - 0.5, 0, lm.anchor.z - 0.5, lm.anchor.x + 0.5, lm.box.y1 + 6, lm.anchor.z + 0.5, MAT.anchor),
      );
    }
    const byId = new Map(ctx.campus.buildings.map((b) => [b.id, b]));
    for (const c of ctx.result.cleared) {
      const b = byId.get(c.id);
      if (b)
        helpers.add(
          outline(
            b.footprint.map(([x, z]) => [x / s, z / s]),
            0.3,
            MAT.cleared,
          ),
        );
    }
  }

  function renderPanel(picked) {
    if (!ctx) {
      panel.replaceChildren(el('h3', {}, '开发者模式'), el('p', {}, '先打开一所学校'));
      return;
    }
    const { result } = ctx;
    const items = result.landmarks.map((lm) =>
      el(
        'li',
        {},
        el('strong', {}, lm.name),
        el('br'),
        `${lm.anchor.lat.toFixed(6)}, ${lm.anchor.lon.toFixed(6)} · heading ${lm.heading}° · ${lm.size.x}×${lm.size.z}×${lm.size.y} 体素 · ${lm.blockCount} 块`,
        ...result.cleared
          .filter((c) => c.landmark === lm.id)
          .map((c) =>
            el('div', { class: 'dev-cleared' }, `✕ 清除 ${c.name || c.id}（重叠 ${(c.ratio * 100).toFixed(0)}%）`),
          ),
      ),
    );
    panel.replaceChildren(
      ...[
        el('h3', {}, '开发者模式 ', el('small', {}, 'F3 关闭')),
        el('p', { class: 'dev-hint' }, '点击任意建筑查看信息。青色框 = 地标，红色 = 被清除的自动建筑，黄色 = 锚点。'),
        el('h4', {}, `地标（${result.landmarks.length}）`),
        items.length ? el('ul', {}, items) : el('p', {}, '这所学校没有地标'),
        result.warnings.length
          ? el(
              'details',
              { class: 'dev-warn' },
              el('summary', {}, `警告（${result.warnings.length}）`),
              el('pre', {}, result.warnings.join('\n')),
            )
          : null,
        picked ? pickedCard(picked) : null,
      ].filter(Boolean),
    );
  }

  function pickedCard(info) {
    const json = JSON.stringify(info.entry, null, 2);
    const ta = el('textarea', { readonly: '', rows: 10, spellcheck: 'false' });
    ta.value = json;
    const btn = el(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(json);
            btn.textContent = '已复制';
          } catch {
            ta.select();
            document.execCommand('copy');
            btn.textContent = '已复制';
          }
          setTimeout(() => (btn.textContent = '复制为地标配置'), 1500);
        },
      },
      '复制为地标配置',
    );
    return el(
      'section',
      { class: 'dev-picked' },
      el('h4', {}, info.title),
      el(
        'dl',
        {},
        el('dt', {}, '中心'),
        el('dd', {}, `${info.entry.lat}, ${info.entry.lon}`),
        el('dt', {}, '朝向'),
        el('dd', {}, `${info.entry.heading}°（主轴相对正北顺时针；正门不朝南时加 90/180/270）`),
        el('dt', {}, '占地'),
        el('dd', {}, `${info.width.toFixed(1)} × ${info.depth.toFixed(1)} 米`),
        el('dt', {}, '高度'),
        el('dd', {}, info.height),
        el('dt', {}, 'OSM'),
        el('dd', {}, info.osmId || '—'),
      ),
      btn,
      ta,
    );
  }

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function onClick(e) {
    if (!enabled || !ctx) return;
    const rect = view.dom.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, view.camera);
    const hit = ray.intersectObjects(view.pickTargets(), false)[0];
    if (!hit) return;
    const s = ctx.result.config.voxelSize;
    // 往表面里推半格，避免正好落在面上
    const p = hit.point.clone().addScaledVector(hit.face.normal, -0.01);
    const mx = p.x * s,
      mz = p.z * s;
    const b = ctx.campus.buildings.find(
      (bd) => pointInRing(mx, mz, bd.footprint) && !(bd.holes || []).some((h) => pointInRing(mx, mz, h)),
    );
    if (!b) {
      selection.clear();
      renderPanel(null);
      return;
    }
    const r = minAreaRect(b.footprint);
    const ll = ctx.projection.toLatLon(r.center[0], r.center[1]);
    const slug = (b.name ? '' : b.osmId?.replace('/', '-')) || `landmark-${b.id.replace(/\W+/g, '-')}`;
    const info = {
      title: b.name || b.osmId || b.id,
      width: r.width,
      depth: r.depth,
      osmId: b.osmId,
      height: `${b.height} 米 · ${b.levels} 层${b.levelsEstimated ? '（估算）' : ''}`,
      entry: {
        id: slug.toLowerCase(),
        name: b.name || '未命名建筑',
        file: `${slug.toLowerCase()}.vox`,
        lat: +ll.lat.toFixed(7),
        lon: +ll.lon.toFixed(7),
        heading: +r.angle.toFixed(1),
        offset: { east: 0, north: 0, up: 0 },
        ...(b.osmId ? { osmId: b.osmId } : {}),
      },
    };
    selection.clear();
    selection.add(
      outline(
        b.footprint.map(([x, z]) => [x / s, z / s]),
        0.4,
        MAT.pick,
      ),
    );
    selection.add(
      outline(
        b.footprint.map(([x, z]) => [x / s, z / s]),
        b.height / s + 1.5,
        MAT.pick,
      ),
    );
    renderPanel(info);
  }
  view.dom.addEventListener('click', onClick);

  function onKey(e) {
    if (e.key !== 'F3') return;
    e.preventDefault();
    toggle();
  }
  window.addEventListener('keydown', onKey);

  function toggle(on = !enabled) {
    enabled = on;
    panel.classList.toggle('hidden', !on);
    helpers.visible = on;
    selection.visible = on;
    if (on) renderPanel(null);
  }

  return {
    get enabled() {
      return enabled;
    },
    setContext(c) {
      ctx = c;
      rebuildHelpers();
      selection.clear();
      if (enabled) renderPanel(null);
    },
    toggle,
    dispose() {
      view.dom.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
      panel.remove();
      view.scene.remove(helpers, selection);
    },
  };
}
