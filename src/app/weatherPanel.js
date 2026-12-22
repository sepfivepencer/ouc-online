// 天气面板：默认跟随学校当地的实时天气、时间和季节，也可以手动切换。
import { el } from './ui.js';
import { PRESETS, toParams, summary, describeCode } from '../weather/conditions.js';
import { fetchWeather, REFRESH_MS } from '../weather/client.js';
import { SEASONS, SEASON_NAMES, SEASON_DAY, dayOfYear, localHours, guessUtcOffset } from '../weather/solar.js';

const SEASON_ICONS = { spring: '🌸', summer: '🌿', autumn: '🍂', winter: '🌲' };

export function createWeatherPanel(host, env, campus, { onTime } = {}) {
  let live = null;          // 最近一次实时数据
  let mode = 'live', season = 'live';
  let utcOffset = guessUtcOffset(campus);
  let disposed = false;

  const button = el('button', { class: 'btn', type: 'button', title: '天气和季节', onclick: () => panel.classList.toggle('hidden') }, '🌤 天气');
  const now = el('p', { class: 'weather-now' }, '正在获取当地天气…');
  const pick = (label, isOn, onclick) => { const b = el('button', { class: 'chip', type: 'button', onclick }, label); b._on = isOn; return b; };
  const weatherRow = el('div', { class: 'chips' },
    pick('📡 实时', () => mode === 'live', () => setMode('live')),
    Object.entries(PRESETS).map(([k, p]) => pick(`${p.icon} ${p.label}`, () => mode === k, () => setMode(k))));
  const seasonRow = el('div', { class: 'chips' },
    pick('📅 当前', () => season === 'live', () => setSeason('live')),
    SEASONS.map((s) => pick(`${SEASON_ICONS[s]} ${SEASON_NAMES[s]}`, () => season === s, () => setSeason(s))));
  const panel = el('div', { class: 'weather-panel hidden' },
    el('button', { class: 'btn weather-close', type: 'button', 'aria-label': '关闭', onclick: () => panel.classList.add('hidden') }, '✕'), now,
    el('h4', {}, '天气'), weatherRow, el('h4', {}, '季节'), seasonRow,
    el('div', { class: 'chips' }, el('button', { class: 'chip', type: 'button', onclick: () => syncTime() }, '🕒 回到当地时间')));
  host.append(panel);

  function paint() {
    for (const b of [...weatherRow.children, ...seasonRow.children]) b.classList.toggle('active', b._on());
    const icon = mode === 'live' ? (live ? describeCode(live.current.weather_code).icon : '🌤') : PRESETS[mode].icon;
    button.textContent = `${icon} ${mode === 'live' && Number.isFinite(live?.current.temperature_2m) ? `${Math.round(live.current.temperature_2m)}°C` : '天气'}`;
  }
  function setMode(m, immediate = false) {
    mode = m;
    if (m !== 'live') env.setWeather(toParams(PRESETS[m].current), immediate);
    else env.setWeather(toParams(live?.current ?? PRESETS.clear.current), immediate);
    paint();
  }
  function setSeason(s) {
    season = s;
    env.setPlace({ utcOffset, day: s === 'live' ? dayOfYear(new Date(), utcOffset) : (SEASON_DAY[s] + (campus.origin.lat < 0 ? 182 : 0)) % 365 });
    paint();
  }
  function syncTime() { env.setTime(localHours(new Date(), utcOffset)); onTime?.(); }

  async function refresh() {
    const data = await fetchWeather(campus.origin);
    if (disposed) return;
    const first = !live;
    if (data) {
      live = data;
      if (data.utcOffset !== utcOffset) { utcOffset = data.utcOffset; setSeason(season); if (first) syncTime(); }
      now.textContent = `${campus.city || campus.name} 现在：${summary(data.current)}`;
    } else if (!live) now.textContent = '暂时拿不到实时天气，先按晴天显示。';
    if (mode === 'live') setMode('live', first);
  }
  const timer = setInterval(refresh, REFRESH_MS);
  setMode('live', true);
  setSeason('live');
  queueMicrotask(() => onTime?.());
  refresh();

  return { button, get choice() { return { mode, season }; }, close() { panel.classList.add('hidden'); }, setMode, setSeason, syncTime, refresh, dispose() { disposed = true; clearInterval(timer); panel.remove(); } };
}
