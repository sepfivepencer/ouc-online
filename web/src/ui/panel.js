// 左侧建筑列表（搜索 + 分类筛选）与右侧详情卡片。手机上列表是抽屉、卡片是底部弹层。
import { buildingUrl } from '../core/deepLink.js';

const $ = (id) => document.getElementById(id);
const isCompact = () => window.matchMedia('(max-width: 768px)').matches;

export function createPanel(buildings, { onSelect, onClose, onEnterLibrary, onCardResize }) {
  const listEl = $('building-list');
  const searchInput = $('search-input');
  const infoCard = $('info-card');
  const cardImg = $('card-img');
  const sidebar = $('sidebar');
  const btnList = $('btn-toggle-list');
  let activeCat = 'all';
  let selectedId = null;

  function setDrawer(open) {
    sidebar.classList.toggle('open', open);
    btnList.classList.toggle('active', open);
  }
  btnList.addEventListener('click', () => setDrawer(!sidebar.classList.contains('open')));

  function renderList() {
    const kw = searchInput.value.trim().toLowerCase();
    listEl.innerHTML = '';
    buildings
      .filter((b) => (activeCat === 'all' || b.cat === activeCat) &&
        (!kw || b.name.toLowerCase().includes(kw) || b.desc.toLowerCase().includes(kw)))
      .forEach((b) => {
        const li = document.createElement('li');
        li.className = 'building-item' + (b.id === selectedId ? ' selected' : '');
        li.innerHTML = `<span class="name">${b.name}</span><span class="badge">${b.phase}</span>`;
        li.addEventListener('click', () => {
          if (isCompact()) setDrawer(false);
          onSelect(b);
        });
        listEl.appendChild(li);
      });
  }

  function showBuilding(b) {
    selectedId = b.id;
    renderList();

    $('card-tag').textContent = b.phase;
    $('card-title').textContent = b.name;
    $('card-desc').textContent = b.desc;
    const meta = $('card-meta');
    meta.innerHTML = (b.meta || `中心相对坐标：(${b.x}m, ${b.z}m)`) +
      (b.id === 'learning-complex'
        ? '<br><button id="btn-enter-lib" class="btn active" style="margin-top:8px;width:100%">进入图书馆中庭（查看悬空木船）</button>'
        : '');
    $('btn-enter-lib')?.addEventListener('click', () => onEnterLibrary(b));

    $('btn-place').setAttribute('href', `#/place/${b.id}`);

    if (b.img) {
      cardImg.src = b.img;
      cardImg.classList.remove('hidden');
    } else {
      cardImg.classList.add('hidden');
    }
    infoCard.classList.remove('hidden');
    infoCard.scrollTop = 0;
  }

  $('close-card').addEventListener('click', () => {
    infoCard.classList.add('hidden');
    selectedId = null;
    renderList();
    onClose?.();
  });

  // 手机上卡片是底部弹层：把它遮住的高度告诉 3D 画面，让选中的建筑落在可见区域
  const reportCardInset = () => {
    const open = !infoCard.classList.contains('hidden');
    onCardResize?.(open && isCompact() ? infoCard.offsetHeight + 8 : 0);
  };
  new ResizeObserver(reportCardInset).observe(infoCard);
  new MutationObserver(reportCardInset).observe(infoCard, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', reportCardInset);

  const btnShare = $('btn-share');
  btnShare.addEventListener('click', async () => {
    if (!selectedId) return;
    const url = buildingUrl(selectedId);
    try {
      await navigator.clipboard.writeText(url);
      btnShare.textContent = '✅ 已复制';
    } catch {
      window.prompt('复制下面的链接：', url);
    }
    setTimeout(() => (btnShare.textContent = '🔗 复制链接'), 1600);
  });

  searchInput.addEventListener('input', renderList);
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      activeCat = btn.dataset.cat;
      renderList();
    });
  });

  renderList();
  return { showBuilding };
}
