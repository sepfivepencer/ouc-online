// 入口：首页 -> 打开学校 -> 校园视图
// 首页只加载搜索要用的代码；three.js 和生成校园的代码等打开学校时才下载，见 loadEngine。
import './styles/app.css';
import { $, toast, hideToast, busy, busyStart } from './app/ui.js';
import { setupHome } from './app/home.js';
import { isAbortError, orAbort, scaleProgress } from './data/progress.js';
import { watchTouch } from './app/device.js';
import { isOutdated, reloadInto, rememberSchool, takePendingSchool } from './app/siteVersion.js';
import { STYLES, currentStyle, saveStyle } from './app/visualStyle.js';
import { clearShareLink, readShareLink } from './app/shareLink.js';
import { BUILTIN_SCHOOLS } from './data/builtinSchools.js';
import { account, takeLoginResult } from './app/account.js';
import { setupAccountPanel } from './app/accountPanel.js';
import { setupLoginPopup } from './app/loginPopup.js';

watchTouch();

const home = setupHome({ onOpen: open });
setupAccountPanel({ account, onSynced: home.refreshRecent });
const loginPopup = setupLoginPopup({
  account,
  // 在校园里点了用 GitHub 登录：回来后接着打开这所学校
  onLeave: () => {
    if (view) rememberSchool(current);
  },
});
const loginResult = takeLoginResult();
account.start({ fresh: loginResult === 'ok' }).then(() => {
  if (loginResult === 'failed') loginPopup.retry('登录没有成功，请再试一次');
  // 从分享链接直接进了校园的人先不打扰，回到首页再弹；刚在 GitHub 点了取消的人这次不再弹
  else if (loginResult !== 'cancelled' && !loading && !view) loginPopup.offer();
});
/** 正在进行的打开流程；× 按钮或 Esc 会 abort 它 */
let loading = null;
let view = null;
let tour = null;
/** 当前打开的学校（首页列表里的那一项） */
let current = null;
/** 从分享链接打开的学校里，朋友的角色和站的位置；回到首页就清掉 */
let shared = null;

// 进度划分：获取校园数据（缓存 / 内置 / 联网下载）占前 60%，生成校园占后 40%
const DATA_SHARE = 0.6;

/**
 * 下载打开学校才用得到的代码：数据转换和校验、3D 引擎、游览。下载过一次后立即返回。
 * 网站更新后旧文件会 404，失败时由 run() 判断要不要刷新到新版本。
 */
async function loadEngine() {
  try {
    const [store, campusView, tour] = await Promise.all([
      import('./app/schoolStore.js'),
      import('./app/campusView.js'),
      import('./app/tour.js'),
    ]);
    return { openSchool: store.openSchool, createCampusView: campusView.createCampusView, startTour: tour.startTour };
  } catch (cause) {
    throw new Error('3D 引擎没有下载完，请检查网络后刷新页面重试', { cause });
  }
}

/**
 * @param {object} school
 * @param {{checkVersion?:boolean}} [opts] 刷新后接着打开时不再检查版本，避免反复刷新
 */
function open(school, { checkVersion = true } = {}) {
  run(
    `正在打开${school.name ? ` ${school.name}` : '朋友分享的学校'}`,
    school,
    async (signal, updated) => {
      busy('正在下载 3D 引擎…', 0);
      const { openSchool } = await orAbort(loadEngine(), signal);
      const campus = await openSchool(school, {
        signal,
        onProgress: scaleProgress(busy, 0, DATA_SHARE),
        onWarning: (m) => toast(m, 8000),
      });
      if (await updated()) return;
      signal.throwIfAborted();
      await showCampus(campus, { signal, onProgress: scaleProgress(busy, DATA_SHARE, 1) });
      current = school;
    },
    { checkVersion },
  );
}

/** 换画风：重新生成当前学校，人还站在原来的地方 */
function switchStyle(style) {
  if (loading || !view?.campus) return;
  const campus = view.school,
    resume = tour.snapshot();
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
  const updated = async () => (await outdated) && !signal.aborted && reloadInto(school);
  try {
    await task(signal, updated);
  } catch (err) {
    if (isAbortError(err) || signal.aborted) {
      goHome();
      toast('已取消');
    } else if (!(await updated())) {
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
  const { createCampusView, startTour } = await loadEngine();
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
  tour = await startTour(view, document.body, {
    onSwitchStyle: switchStyle,
    onLogin: () => loginPopup.ask('登录后就能在聊天室发言，换设备也能找回你的角色。'),
    resume,
    shared,
  });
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
  shared = null;
  clearShareLink();
  home.show();
  loginPopup.offer();
}

$('btn-home').addEventListener('click', () => {
  loading?.abort();
  goHome();
});

// 捏脸面板也用到 three.js，点了才下载
$('btn-avatar').addEventListener('click', async ({ currentTarget: button }) => {
  button.disabled = true;
  toast('正在打开捏脸面板…', 30_000);
  try {
    const { openAvatarEditor } = await import('./app/avatarEditor.js');
    await openAvatarEditor();
    hideToast();
  } catch (err) {
    console.error(err);
    if (await isOutdated()) location.reload();
    else toast('捏脸面板没有下载完，请检查网络后刷新页面重试', 8000);
  } finally {
    button.disabled = false;
  }
});

const pending = takePendingSchool();
shared = readShareLink();
if (shared) {
  const id = shared.schoolId;
  open(BUILTIN_SCHOOLS.find((s) => s.id === id) ?? { id }, { checkVersion: !pending });
} else if (pending) {
  open(pending.school, { checkVersion: false });
  if (pending.updated) toast('网站刚更新，已换到新版本');
}
