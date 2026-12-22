// 入口：首页 -> 打开学校 -> 校园视图
import './styles/app.css';
import { $, toast, busy, busyStart } from './app/ui.js';
import { setupHome } from './app/home.js';
import { openSchool } from './app/schoolStore.js';
import { createCampusView } from './app/campusView.js';
import { startTour } from './app/tour.js';
import { openAvatarEditor } from './app/avatarEditor.js';
import { isAbortError, scaleProgress } from './data/progress.js';
import { watchTouch } from './app/device.js';
import { isOutdated, reloadInto, takePendingSchool } from './app/siteVersion.js';

watchTouch();

const home = setupHome({ onOpen: open });
/** 正在进行的打开流程；× 按钮或 Esc 会 abort 它 */
let loading = null;
let view = null;
let tour = null;

// 进度划分：获取校园数据（缓存 / 内置 / 联网下载）占前 60%，生成体素世界占后 40%
const DATA_SHARE = 0.6;

/**
 * @param {object} school
 * @param {{checkVersion?:boolean}} [opts] 刷新后接着打开时不再检查版本，避免反复刷新
 */
async function open(school, { checkVersion = true } = {}) {
  if (loading) return;
  const controller = new AbortController();
  loading = controller;
  const { signal } = controller;
  busyStart(`正在打开 ${school.name}`, { onCancel: () => controller.abort() });
  // 和读取校园数据同时进行，不拖慢打开
  const outdated = checkVersion ? isOutdated() : Promise.resolve(false);
  const updated = async () => await outdated && !signal.aborted && reloadInto(school);
  try {
    const campus = await openSchool(school, {
      signal,
      onProgress: scaleProgress(busy, 0, DATA_SHARE),
      onWarning: (m) => toast(m, 8000)
    });
    if (await updated()) return;
    signal.throwIfAborted();
    await showCampus(campus, { signal, onProgress: scaleProgress(busy, DATA_SHARE, 1) });
  } catch (err) {
    if (isAbortError(err) || signal.aborted) {
      goHome();
      toast('已取消');
    } else if (!await updated()) {
      console.error(err);
      toast(`打开失败：${err.message}`, 8000);
      goHome();
    }
  } finally {
    busy(null);
    if (loading === controller) loading = null;
  }
}

/**
 * @param {object} campus
 * @param {{signal?:AbortSignal, onProgress?:(text:string, fraction?:number)=>void}} [opts]
 */
async function showCampus(campus, { signal, onProgress = busy } = {}) {
  home.hide();
  $('topbar').classList.remove('hidden');
  $('campus-name').textContent = campus.name;
  $('campus-meta').textContent = ` ${campus.buildings.length} 栋建筑 · ${campus.roads.length} 条道路`;
  closeCampus();
  view = createCampusView($('viewport'));
  if (import.meta.env.DEV) window.__view = view;
  onProgress('正在生成体素世界…', 0);
  await view.load(campus, { onProgress, signal });
  signal?.throwIfAborted();
  tour = await startTour(view, document.body);
  if (import.meta.env.DEV) window.__tour = tour;
}
if (import.meta.env.DEV) window.__showCampus = (c) => showCampus(c).finally(() => busy(null));

/** 释放校园视图和游览控制 */
function closeCampus() {
  tour?.dispose();
  tour = null;
  view?.dispose();
  view = null;
}

function goHome() {
  $('topbar').classList.add('hidden');
  closeCampus();
  home.show();
}

$('btn-home').addEventListener('click', () => {
  loading?.abort();
  goHome();
});

$('btn-avatar').addEventListener('click', () => openAvatarEditor());

const pending = takePendingSchool();
if (pending) {
  open(pending, { checkVersion: false });
  toast('网站刚更新，已换到新版本');
}
