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
import { STYLES, currentStyle, saveStyle } from './app/visualStyle.js';

watchTouch();

const home = setupHome({ onOpen: open });
/** 正在进行的打开流程；× 按钮或 Esc 会 abort 它 */
let loading = null;
let view = null;
let tour = null;
/** 当前打开的学校（首页列表里的那一项） */
let current = null;

// 进度划分：获取校园数据（缓存 / 内置 / 联网下载）占前 60%，生成校园占后 40%
const DATA_SHARE = 0.6;

/**
 * @param {object} school
 * @param {{checkVersion?:boolean}} [opts] 刷新后接着打开时不再检查版本，避免反复刷新
 */
function open(school, { checkVersion = true } = {}) {
  run(`正在打开 ${school.name}`, school, async (signal, updated) => {
    const campus = await openSchool(school, {
      signal,
      onProgress: scaleProgress(busy, 0, DATA_SHARE),
      onWarning: (m) => toast(m, 8000)
    });
    if (await updated()) return;
    signal.throwIfAborted();
    await showCampus(campus, { signal, onProgress: scaleProgress(busy, DATA_SHARE, 1) });
    current = school;
  }, { checkVersion });
}

/** 换画风：重新生成当前学校，人还站在原来的地方 */
function switchStyle(style) {
  if (loading || !view?.campus) return;
  const campus = view.school, resume = tour.snapshot();
  saveStyle(style);
  run(`正在换成${STYLES[style]}画风`, current, async (signal, updated) => {
    // 重新生成时要再下载一遍地标模型，网站更新后旧文件已经不在了
    if (await updated()) return;
    signal.throwIfAborted();
    await showCampus(campus, { signal, resume });
  });
}

/**
 * 带加载面板和取消按钮地执行一次打开流程；失败或取消都回到首页。
 * @param {string} title
 * @param {object} school 网站已经更新时，刷新后接着打开它
 * @param {(signal:AbortSignal, updated:()=>Promise<boolean>)=>Promise<void>} task updated() 为 true 表示页面正在刷新到新版本
 * @param {{checkVersion?:boolean}} [opts]
 */
async function run(title, school, task, { checkVersion = true } = {}) {
  if (loading) return;
  const controller = new AbortController();
  loading = controller;
  const { signal } = controller;
  busyStart(title, { onCancel: () => controller.abort() });
  // 和任务同时进行，不拖慢打开
  const outdated = checkVersion ? isOutdated() : Promise.resolve(false);
  const updated = async () => await outdated && !signal.aborted && reloadInto(school);
  try {
    await task(signal, updated);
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
 * @param {{signal?:AbortSignal, onProgress?:(text:string, fraction?:number)=>void, resume?:object}} [opts] resume：换画风前的位置和天气
 */
async function showCampus(campus, { signal, onProgress = busy, resume } = {}) {
  home.hide();
  $('topbar').classList.remove('hidden');
  $('campus-name').textContent = campus.name;
  $('campus-meta').textContent = ` ${campus.buildings.length} 栋建筑 · ${campus.roads.length} 条道路`;
  closeCampus();
  view = createCampusView($('viewport'), { style: currentStyle() });
  if (import.meta.env.DEV) window.__view = view;
  onProgress('正在生成校园…', 0);
  await view.load(campus, { onProgress, signal });
  signal?.throwIfAborted();
  tour = await startTour(view, document.body, { onSwitchStyle: switchStyle, resume });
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
