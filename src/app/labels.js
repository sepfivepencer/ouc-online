// 建筑名称标签：只在靠近时显示（HTML 叠加层，每帧投影位置）。
import * as THREE from 'three';
import { el } from './ui.js';

export function createLabels(parent, camera) {
  const layer = el('div', { class: 'labels' });
  parent.append(layer);
  /** @type {{name:string, pos:THREE.Vector3, el:HTMLElement|null}[]} */
  let items = [];
  let near = [];
  let timer = 0;
  const v = new THREE.Vector3();
  let visible = true;

  return {
    /** buildings：[{name, x, z, top}]（方块坐标） */
    setItems(list) {
      layer.replaceChildren();
      items = list.filter((b) => b.name).map((b) => ({ name: b.name, pos: new THREE.Vector3(b.x, b.top + 2.5, b.z), el: null }));
      near = [];
    },
    setVisible(on) { visible = on; layer.classList.toggle('hidden', !on); },
    get visible() { return visible; },
    /** focus：用来判断远近的位置（第三人称 = 角色；鸟瞰 = 镜头焦点） */
    update(dt, focus, radius = 70, max = 14) {
      if (!visible) return;
      timer -= dt;
      if (timer <= 0) {
        timer = 0.25;
        const r2 = radius * radius;
        const next = items
          .map((it) => ({ it, d: (it.pos.x - focus.x) ** 2 + (it.pos.z - focus.z) ** 2 }))
          .filter((o) => o.d < r2).sort((a, b) => a.d - b.d).slice(0, max).map((o) => o.it);
        for (const it of near) if (!next.includes(it)) { it.el?.remove(); it.el = null; }
        for (const it of next) if (!it.el) { it.el = el('div', { class: 'label' }, it.name); layer.append(it.el); }
        near = next;
      }
      const w = layer.clientWidth, h = layer.clientHeight;
      for (const it of near) {
        v.copy(it.pos).project(camera);
        const show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
        it.el.style.display = show ? '' : 'none';
        if (show) it.el.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
      }
    },
    dispose() { layer.remove(); }
  };
}
