// 入口：首页 -> 打开学校 -> 校园视图
import './styles/app.css';
import { $, toast, busy } from './app/ui.js';
import { setupHome } from './app/home.js';
import { openSchool } from './app/schoolStore.js';
import { createCampusView } from './app/campusView.js';

const home = setupHome({ onOpen: open });
let opening = false;

async function open(school) {
  if (opening) return;
  opening = true;
  try {
    busy(`正在打开 ${school.name}…`);
    const campus = await openSchool(school, { onProgress: busy, onWarning: (m) => toast(m, 8000) });
    showCampus(campus);
  } catch (err) {
    console.error(err);
    toast(`打开失败：${err.message}`, 8000);
  } finally {
    busy(null);
    opening = false;
  }
}

function showCampus(campus) {
  home.hide();
  $('topbar').classList.remove('hidden');
  $('campus-name').textContent = campus.name;
  $('campus-meta').textContent = ` ${campus.buildings.length} 栋建筑 · ${campus.roads.length} 条道路 · ${campus.trees.length} 棵树`;
  view?.dispose();
  view = createCampusView($('viewport'));
  view.load(campus);
  if (import.meta.env.DEV) window.__view = view;
}
let view = null;
if (import.meta.env.DEV) window.__showCampus = showCampus;

$('btn-home').addEventListener('click', () => {
  $('topbar').classList.add('hidden');
  view?.dispose();
  view = null;
  home.show();
});
