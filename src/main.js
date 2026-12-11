// 入口：首页 -> 打开学校 -> 校园视图
import './styles/app.css';
import { $, toast, busy } from './app/ui.js';
import { setupHome } from './app/home.js';
import { openSchool } from './app/schoolStore.js';
import { createCampusView } from './app/campusView.js';
import { startTour } from './app/tour.js';
import { openSkinManager } from './app/skinManager.js';

const home = setupHome({ onOpen: open });
let opening = false;
let view = null;
let tour = null;

async function open(school) {
  if (opening) return;
  opening = true;
  try {
    busy(`正在打开 ${school.name}…`);
    const campus = await openSchool(school, { onProgress: busy, onWarning: (m) => toast(m, 8000) });
    await showCampus(campus);
  } catch (err) {
    console.error(err);
    toast(`打开失败：${err.message}`, 8000);
  } finally {
    busy(null);
    opening = false;
  }
}

async function showCampus(campus) {
  home.hide();
  $('topbar').classList.remove('hidden');
  $('campus-name').textContent = campus.name;
  $('campus-meta').textContent = ` ${campus.buildings.length} 栋建筑 · ${campus.roads.length} 条道路`;
  tour?.dispose();
  view?.dispose();
  view = createCampusView($('viewport'));
  if (import.meta.env.DEV) window.__view = view;
  busy('正在生成体素世界…');
  await view.load(campus, { onProgress: busy });
  tour = await startTour(view, document.body);
  if (import.meta.env.DEV) window.__tour = tour;
}
if (import.meta.env.DEV) window.__showCampus = (c) => showCampus(c).finally(() => busy(null));

$('btn-home').addEventListener('click', () => {
  $('topbar').classList.add('hidden');
  tour?.dispose();
  tour = null;
  view?.dispose();
  view = null;
  home.show();
});

$('btn-skins').addEventListener('click', () => openSkinManager());
