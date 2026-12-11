// 皮肤管理弹窗：列出默认和导入的皮肤；可从本地 PNG、图片链接或玩家名导入，实时 3D 预览，确认后保存并应用。
import * as THREE from 'three';
import { el, toast } from './ui.js';
import { createCharacter, animateCharacter } from './character/model.js';
import { listSkins, loadSkin, readSkinFile, saveSkin, deleteSkin, getActiveSkinId, setActiveSkinId, textureFromPixels } from './character/skins.js';
import { fetchPlayerSkin, fetchSkinFromUrl } from './character/skinSources.js';

/** 正面缩略图：头 + 身体 + 四肢的正面拼成 16×32 */
function thumbnail(pixels) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 32;
  const src = document.createElement('canvas');
  src.width = src.height = 64;
  src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), 64, 64), 0, 0);
  const g = c.getContext('2d');
  const blit = (sx, sy, w, h, dx, dy) => g.drawImage(src, sx, sy, w, h, dx, dy, w, h);
  blit(8, 8, 8, 8, 4, 0); blit(40, 8, 8, 8, 4, 0);    // 头 + 帽子层
  blit(20, 20, 8, 12, 4, 8);                          // 身体
  blit(44, 20, 4, 12, 0, 8); blit(36, 52, 4, 12, 12, 8); // 手臂
  blit(4, 20, 4, 12, 4, 20); blit(20, 52, 4, 12, 8, 20); // 腿
  c.className = 'skin-thumb';
  return c;
}

/** 小 3D 预览（自动旋转） */
function createPreview(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(200, 260);
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#666666', 2));
  const dl = new THREE.DirectionalLight('#ffffff', 1.5);
  dl.position.set(2, 3, 4);
  scene.add(dl);
  const cam = new THREE.PerspectiveCamera(35, 200 / 260, 0.1, 20);
  cam.position.set(0, 1.1, 4.2);
  cam.lookAt(0, 0.9, 0);
  let ch = null, t = 0, raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    t += 1 / 60;
    if (ch) { ch.root.rotation.y = t * 0.8; animateCharacter(ch, { speed: 2.5, onGround: true, time: t }, 1 / 60); }
    renderer.render(scene, cam);
  };
  loop();
  return {
    show(skin) {
      if (ch) { scene.remove(ch.root); ch.dispose(); }
      ch = createCharacter(textureFromPixels(skin.pixels), skin.slim);
      scene.add(ch.root);
    },
    dispose() { cancelAnimationFrame(raf); ch?.dispose(); renderer.dispose(); renderer.domElement.remove(); }
  };
}

/**
 * @param {{onChange?:(skin:object)=>void}} opts
 */
export async function openSkinManager({ onChange } = {}) {
  const backdrop = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: 'modal', role: 'dialog', 'aria-label': '皮肤管理' });
  backdrop.append(box);
  document.body.append(backdrop);
  const previewWrap = el('div', { class: 'skin-preview' });
  const preview = createPreview(previewWrap);
  const listEl = el('ul', { class: 'skin-list' });
  const file = el('input', { type: 'file', accept: 'image/png', class: 'hidden' });
  const pending = el('div', { class: 'skin-pending hidden' });
  let active = await getActiveSkinId();

  const close = () => { preview.dispose(); backdrop.remove(); window.removeEventListener('keydown', onEsc, true); };
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onEsc, true);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

  async function refresh() {
    const skins = await listSkins();
    listEl.replaceChildren(...await Promise.all(skins.map(async (s) => {
      const full = await loadSkin(s.id);
      const li = el('li', { class: s.id === active ? 'active' : '' },
        el('button', { type: 'button', class: 'skin-pick', title: s.name, onclick: async () => {
          active = s.id;
          await setActiveSkinId(s.id);
          preview.show(full);
          onChange?.(full);
          refresh();
        } }, thumbnail(full.pixels), el('span', {}, s.name), el('small', {}, s.slim ? '细手臂' : '标准')),
        s.builtin ? null : el('button', { type: 'button', class: 'skin-del', title: '删除', onclick: async () => {
          await deleteSkin(s.id);
          if (active === s.id) {
            active = skins[0].id;
            await setActiveSkinId(active);
            const fallback = await loadSkin(active);
            preview.show(fallback);
            onChange?.(fallback);
          }
          refresh();
        } }, '✕'));
      return li;
    })));
  }

  /** 读取到皮肤后：预览，填名称和模型，确认后保存 */
  async function stage(blob, defaultName, note) {
    const skin = await readSkinFile(blob);
    preview.show(skin);
    const name = el('input', { type: 'text', value: defaultName.slice(0, 20), 'aria-label': '皮肤名称' });
    const slim = el('input', { type: 'checkbox', ...(skin.slim ? { checked: '' } : {}) });
    slim.addEventListener('change', () => { skin.slim = slim.checked; preview.show(skin); });
    pending.replaceChildren(
      el('p', {}, `${note}${skin.legacy ? '（旧版 64×32，已自动转换）' : ''}，左侧是实时预览。`),
      el('label', {}, '名称 ', name),
      el('label', {}, slim, ' 细手臂模型'),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const id = await saveSkin({ name: name.value.trim(), pixels: skin.pixels, slim: skin.slim });
          active = id;
          await setActiveSkinId(id);
          onChange?.(await loadSkin(id));
          pending.classList.add('hidden');
          toast('皮肤已保存并应用');
          refresh();
        } }, '保存并应用'),
        el('button', { class: 'btn', type: 'button', onclick: async () => { pending.classList.add('hidden'); preview.show(await loadSkin(active)); } }, '取消')));
    pending.classList.remove('hidden');
  }

  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      await stage(f, f.name.replace(/\.png$/i, ''), `已读取 ${f.name}`);
    } catch (err) {
      toast(`无法使用这个文件：${err.message}`, 6000);
    }
  });

  /** 一行输入框 + 按钮；按钮执行期间禁用，回车也能提交 */
  function onlineRow(placeholder, label, run) {
    const input = el('input', { type: 'text', placeholder, 'aria-label': placeholder, spellcheck: 'false', autocomplete: 'off' });
    const go = el('button', { class: 'btn', type: 'button' }, label);
    const submit = async () => {
      if (!input.value.trim() || go.disabled) return;
      go.disabled = true;
      const old = go.textContent;
      go.textContent = '读取中…';
      try {
        await run(input.value);
      } catch (err) {
        toast(err.message, 7000);
      } finally {
        go.disabled = false;
        go.textContent = old;
      }
    };
    go.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    return el('div', { class: 'skin-online' }, input, go);
  }

  const byName = onlineRow('玩家名或 UUID', '按玩家名导入', async (v) => {
    const { blob, source, name } = await fetchPlayerSkin(v);
    await stage(blob, name, `已从 ${source} 取到玩家「${name}」的皮肤`);
  });
  const byUrl = onlineRow('皮肤 PNG 图片链接', '按链接导入', async (v) => {
    const { blob, name } = await fetchSkinFromUrl(v);
    await stage(blob, name, '已从链接读取皮肤');
  });

  box.append(
    el('header', { class: 'modal-head' }, el('h2', {}, '方块角色皮肤'), el('button', { class: 'btn', type: 'button', onclick: close }, '关闭')),
    el('div', { class: 'modal-body skin-body' },
      previewWrap,
      el('div', { class: 'skin-side' },
        listEl,
        el('button', { class: 'btn primary', type: 'button', onclick: () => file.click() }, '导入皮肤 PNG'),
        byUrl,
        byName,
        el('p', { class: 'hint' }, '支持 64×64 和旧版 64×32 的方块角色皮肤，标准和细手臂两种模型。链接导入需要对方网站允许跨域读取图片；按玩家名导入通过第三方皮肤镜像获取。皮肤只保存在这台设备的浏览器里。'),
        pending, file)));
  preview.show(await loadSkin(active));
  refresh();
}
