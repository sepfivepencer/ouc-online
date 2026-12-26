// 天气面板：默认跟随学校当地的实时天气、时间和季节，也可以手动切换。
import { el } from './ui.js';
import { PRESETS, toParams, summary, describeCode } from '../weather/conditions.js';
import { fetchWeather, REFRESH_MS } from '../weather/client.js';
import { withAir } from '../weather/airQuality.js';
import { bellOn, setBell, ring } from '../life/bell.js';
import { SEASONS, SEASON_NAMES, SEASON_DAY, dayOfYear, localHours, guessUtcOffset } from '../weather/solar.js';

const SEASON_ICONS = { spring: '🌸', summer: '🌿', autumn: '🍂', winter: '🌲' };

export function createWeatherPanel(host, env, campus, { onTime } = {}) {
  let live = null; // 最近一次实时数据
  let mode = 'live',
    season = 'live';
  let utcOffset = guessUtcOffset(campus);
  let disposed = false;
  let air = null; // 当地现在的空气质量，跟随实时天气时才用
  let facts = null; // 「此刻」几行字从哪来

  const button = el(
    'button',
    {
      class: 'btn',
      type: 'button',
      title: '天气、季节和此刻的校园',
      onclick: () => {
        panel.classList.toggle('hidden');
        tell();
      },
    },
    '🌤 天气',
  );
  const now = el('p', { class: 'weather-now' }, '正在获取当地天气…');
  const list = el('dl', { class: 'live-facts' });
  // 天气和季节不会发给同校的其他人，自己选了以后要说清楚
  const mineText = el('span');
  const mine = el(
    'p',
    { class: 'weather-mine hidden' },
    mineText,
    el('button', { class: 'chip', type: 'button', onclick: () => backToLive() }, '📡 回到实时'),
  );
  const pick = (label, isOn, onclick) => {
    const b = el('button', { class: 'chip', type: 'button', onclick }, label);
    b._on = isOn;
    return b;
  };
  const weatherRow = el(
    'div',
    { class: 'chips' },
    pick(
      '📡 实时',
      () => mode === 'live',
      () => setMode('live'),
    ),
    Object.entries(PRESETS).map(([k, p]) =>
      pick(
        `${p.icon} ${p.label}`,
        () => mode === k,
        () => setMode(k),
      ),
    ),
  );
  const seasonRow = el(
    'div',
    { class: 'chips' },
    pick(
      '📅 当前',
      () => season === 'live',
      () => setSeason('live'),
    ),
    SEASONS.map((s) =>
      pick(
        `${SEASON_ICONS[s]} ${SEASON_NAMES[s]}`,
        () => season === s,
        () => setSeason(s),
      ),
    ),
  );
  const bell = el(
    'button',
    {
      class: 'chip',
      type: 'button',
      onclick: () => {
        setBell(!bellOn());
        paint();
        if (bellOn()) ring('下课');
      },
    },
    '🔔 上下课铃',
  );
  const panel = el(
    'div',
    { class: 'weather-panel hidden' },
    el(
      'button',
      {
        class: 'btn weather-close',
        type: 'button',
        'aria-label': '关闭',
        onclick: () => panel.classList.add('hidden'),
      },
      '✕',
    ),
    now,
    list,
    mine,
    el('h4', {}, '天气'),
    weatherRow,
    el('h4', {}, '季节'),
    seasonRow,
    el(
      'div',
      { class: 'chips' },
      el('button', { class: 'chip', type: 'button', onclick: () => syncTime() }, '🕒 回到当地时间'),
      bell,
    ),
  );
  host.append(panel);

  function paint() {
    for (const b of [...weatherRow.children, ...seasonRow.children]) b.classList.toggle('active', b._on());
    bell.classList.toggle('active', bellOn());
    const picked = [mode !== 'live' && '天气', season !== 'live' && '季节'].filter(Boolean).join('和');
    mine.classList.toggle('hidden', !picked);
    mineText.textContent = `这是你选的${picked}，只有你自己看到，别人那边不会变。`;
    const icon = mode === 'live' ? (live ? describeCode(live.current.weather_code).icon : '🌤') : PRESETS[mode].icon;
    button.textContent = `${icon} ${mode === 'live' && Number.isFinite(live?.current.temperature_2m) ? `${Math.round(live.current.temperature_2m)}°C` : '天气'}`;
  }
  /** 天气参数再叠上空气质量：实时天气用当地的，雾霾、沙尘两个预设自带 */
  function applyWeather(immediate) {
    const params = toParams(mode === 'live' ? (live?.current ?? PRESETS.clear.current) : PRESETS[mode].current);
    env.setWeather(withAir(params, mode === 'live' ? air : PRESETS[mode].air), immediate);
  }
  function setMode(m, immediate = false) {
    mode = m;
    applyWeather(immediate);
    paint();
  }
  /** 刷新「此刻」的几行字 */
  function tell() {
    if (panel.classList.contains('hidden') || !facts) return;
    list.replaceChildren(...facts().flatMap(([icon, text]) => [el('dt', {}, icon), el('dd', {}, text)]));
  }
  function setSeason(s) {
    season = s;
    env.setPlace({
      utcOffset,
      day: s === 'live' ? dayOfYear(new Date(), utcOffset) : (SEASON_DAY[s] + (campus.origin.lat < 0 ? 182 : 0)) % 365,
    });
    paint();
  }
  function backToLive() {
    setMode('live');
    setSeason('live');
  }
  function syncTime() {
    env.setTime(localHours(new Date(), utcOffset));
    onTime?.();
  }

  async function refresh() {
    const data = await fetchWeather(campus.origin);
    if (disposed) return;
    const first = !live;
    if (data) {
      live = data;
      if (data.utcOffset !== utcOffset) {
        utcOffset = data.utcOffset;
        setSeason(season);
        if (first) syncTime();
      }
      now.textContent = `${campus.city || campus.name} 现在：${summary(data.current)}`;
    } else if (!live) now.textContent = '暂时拿不到实时天气，先按晴天显示。';
    if (mode === 'live') setMode('live', first);
  }
  const timer = setInterval(refresh, REFRESH_MS),
    telling = setInterval(tell, 3000);
  setMode('live', true);
  setSeason('live');
  queueMicrotask(() => onTime?.());
  refresh();

  return {
    button,
    get choice() {
      return { mode, season };
    },
    close() {
      panel.classList.add('hidden');
    },
    setMode,
    setSeason,
    syncTime,
    refresh,
    /** @param {ReturnType<typeof import('../weather/airQuality.js').airAt>} a */
    setAir(a) {
      air = a;
      if (mode === 'live') applyWeather(false);
    },
    /** @param {()=>Array<[string, string]>} fn 图标和文字 */
    setFacts(fn) {
      facts = fn;
      tell();
    },
    dispose() {
      disposed = true;
      clearInterval(timer);
      clearInterval(telling);
      panel.remove();
    },
  };
}
