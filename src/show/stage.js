// 烟花演出的总控：入场、倒数、按时间表放烟花和字幕、镜头、结束后重看。
// 只有打开演出链接（link.js）才会下载这里的代码。
import * as THREE from 'three';
import { el, hideToast } from '../app/ui.js';
import { groundAt, scatter } from '../app/spawn.js';
import { createClock } from './clock.js';
import { createFireworks } from './fireworks.js';
import { wordWidth } from './skyText.js';
import { createSound } from './sound.js';
import { WORD_LIFE, buildTimeline, shotAt } from './timeline.js';

/** 演出在清华的这座建筑前面 */
const HALL = 'thu-auditorium';
/** 观众站在大礼堂南边多远（米） */
const LAWN = 56;
/** 画面里的钟点：天已经全黑，也过了最后一次下课铃 */
const NIGHT = 22;
/** 开场前多少秒带大家到草坪上、换成演出镜头 */
const SEAT = 20;
/** 试放、重看时，点了以后多少秒开场 */
const LEAD = 12;

const pad = (n) => String(n).padStart(2, '0');
/** @param {number} s 秒 */
export function countdownText(s) {
  const n = Math.max(0, Math.ceil(s)),
    days = Math.floor(n / 86400);
  return `${days ? `${days} 天 ` : ''}${pad(Math.floor(n / 3600) % 24)}:${pad(Math.floor(n / 60) % 60)}:${pad(n % 60)}`;
}
/** @param {number} ms @param {string} [timeZone] 不写就是设备所在的时区 */
export const clockText = (ms, timeZone) =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(ms);

/**
 * 要在生成校园之前调用：演出的灯这时就放进场景。灯的数量变了，所有材质都要重新编译，放晚了会卡住一下。
 * @param {ReturnType<typeof import('../app/campusView.js').createCampusView>} view
 * @param {import('./link.js').Show} show
 */
export function createStage(view, show) {
  const { scene, camera, renderer } = view;
  const light = new THREE.PointLight('#ffb27a', 0, 0, 1.1);
  scene.add(light);
  const clock = createClock();
  const synced = clock.sync();
  let stop = null;

  /** @param {Awaited<ReturnType<typeof import('../app/tour.js').startTour>>} tour 校园已经生成好 */
  function begin(tour) {
    const timeline = buildTimeline(show),
      fireworks = createFireworks(timeline.bursts),
      hall = view.result.landmarks.find((l) => l.id === HALL).anchor,
      words = timeline.bursts.filter((b) => b.kind === 'word');
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    fireworks.points.position.set(hall.x, 0, hall.z);
    scene.add(fireworks.points);
    tour.weather.setMode('clear', true);
    tour.setTime(NIGHT);

    /** 开场的服务器时间（毫秒）；null 表示还没入场，或者已经演完 */
    let start = null;
    const showTime = () => (start === null ? null : (clock.now() - start) / 1000);
    const sound = createSound(timeline, showTime);

    // ---- 界面 ----
    const pill = el('div', { class: 'show-pill hidden', role: 'timer' }),
      count = el('div', { class: 'show-count', 'aria-hidden': 'true' }),
      line = el('p', { class: 'show-line', 'aria-live': 'polite' });
    const btnRoam = el('button', { class: 'btn', type: 'button', onclick: () => setRoam(!roam) }),
      btnMute = el('button', {
        class: 'btn',
        type: 'button',
        onclick: () => {
          sound.setMuted(!sound.muted);
          paint();
        },
      });
    const tools = el('div', { class: 'show-tools hidden' }, btnRoam, btnMute);
    const card = el('section', { class: 'show-card', 'aria-label': '烟花演出' });
    const layer = el('div', { class: 'show-layer' }, count, line, pill, tools, card);
    document.body.append(layer);

    let seated = false, // 正在用演出镜头
      roam = false, // 自己选了到处走
      heard = 0; // 「刚才响了三声」显示到什么时候
    function paint() {
      btnRoam.textContent = roam ? '🎥 回到观众席' : '🚶 自由走动';
      btnMute.textContent = sound.muted ? '🔇 打开声音' : '🔊 静音';
    }
    paint();
    const setText = (node, text) => {
      if (node.textContent !== text) node.textContent = text;
    };

    /** 换成（或离开）演出镜头：收起校园的按钮，人站到草坪上 */
    function setSeated(on) {
      if (seated === on) return;
      seated = on;
      layer.classList.toggle('seated', on);
      document.body.classList.toggle('in-show', on);
      view.props.setHidden('picnic', on); // 草坪上的野餐桌正好挡在镜头前
      if (!on) return;
      hideToast();
      const center = { x: hall.x, z: hall.z + LAWN, yaw: Math.PI };
      const spot = scatter(view.world, center);
      tour.placeAt({ ...spot, y: groundAt(view.world, spot.x, spot.z) ?? 2 }, { look: 0, pitch: -0.35 });
    }
    function setRoam(on) {
      roam = on;
      paint();
      if (on) setSeated(false); // 回到观众席由下一帧处理
    }

    function enter() {
      const now = clock.now(),
        over = show.at !== null && now > show.at + timeline.duration * 1000;
      start = show.at === null || over ? now + LEAD * 1000 : show.at;
      heard = sound.open() ? performance.now() + 9000 : 0;
      keepAwake();
      card.classList.add('hidden');
    }
    function finish() {
      start = null;
      setRoam(false);
      setSeated(false);
      for (const node of [pill, tools]) node.classList.add('hidden');
      setText(line, '');
      setText(count, '');
      card.replaceChildren(
        el('h2', {}, '演出结束了'),
        el(
          'div',
          { class: 'show-actions' },
          el(
            'button',
            {
              class: 'btn primary',
              type: 'button',
              onclick: () => {
                start = clock.now() + LEAD * 1000;
                card.classList.add('hidden');
              },
            },
            '再看一遍',
          ),
          el('button', { class: 'btn', type: 'button', onclick: () => card.classList.add('hidden') }, '留下来逛逛'),
        ),
      );
      card.classList.remove('hidden');
    }

    // 入场：浏览器要人点过一下才让出声，所以必须有这个按钮
    const state = el('p', { class: 'show-state' }),
      btnEnter = el('button', { class: 'btn primary', type: 'button', disabled: '', onclick: enter }, '正在对时…');
    card.append(
      el('h2', {}, '🎆 烟花演出'),
      ...(show.at === null ? [] : [el('p', {}, `开场：${clockText(show.at, 'Asia/Shanghai')}（北京时间）`)]),
      state,
      el('div', { class: 'show-actions' }, btnEnter),
      el('small', {}, '有音乐和烟花的声音，戴耳机更好。手机横过来看，字更大。'),
    );
    function paintGate() {
      const left = show.at === null ? null : (show.at - clock.now()) / 1000;
      if (left === null) setText(state, `点入场后 ${LEAD} 秒开场。`);
      else if (left > 0)
        setText(state, `还有 ${countdownText(left)}。先入场，可以在校园里走走，开场前会带你到草坪上。`);
      else if (left > -timeline.duration) setText(state, '已经开演，入场后从现在这一秒接着看。');
      else setText(state, '这场已经演完了，入场后为你重放一遍。');
    }
    synced.then((ok) => {
      btnEnter.disabled = false;
      btnEnter.textContent = '入场';
      if (!ok && show.at !== null) card.append(el('small', {}, '没有连上服务器对时，开场时间以你的设备为准。'));
    });

    // ---- 每一帧 ----
    const size = new THREE.Vector2(),
      forward = new THREE.Vector3(),
      toWord = new THREE.Vector3(),
      tint = new THREE.Color();
    /** 字最多能有多大，才不会超出画面两边 */
    function wordFit(t) {
      const w = words.find((b) => t >= b.t - 1 && t < b.t + WORD_LIFE + 1);
      if (!w || !seated) return 1;
      camera.getWorldDirection(forward);
      const depth = toWord
        .set(hall.x + w.x, w.y, hall.z + w.z)
        .sub(camera.position)
        .dot(forward);
      const wide = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
      return Math.min(1, (wide * 0.9) / wordWidth(w.text));
    }
    /** 烟花照亮地面：跟着最亮的那一发走 */
    function lightUp(t) {
      let sum = 0,
        top = 0;
      for (const b of timeline.bursts) {
        if (b.t > t) break;
        const age = t - b.t;
        if (!b.flash || age > 3) continue;
        const k = Math.min(1, age / 0.12) * Math.exp(-age * 1.7) * (b.size / 60);
        sum += k;
        if (k > top) {
          top = k;
          light.position.set(hall.x + b.x * 0.7, b.y * 0.8, hall.z + 20);
          tint.set(b.color);
        }
      }
      light.color.lerp(tint, 0.3);
      light.intensity = Math.min(sum, 1.4) * (calm ? 90 : 420);
    }
    function film(t) {
      const { eye, look, fov } = shotAt(timeline.shots, calm ? 0 : t);
      const sway = calm ? 0 : Math.sin(t * 0.13) * 1.2;
      camera.fov = camera.aspect < 1 ? fov + 12 : fov; // 竖着拿手机：看高一点、宽一点
      camera.updateProjectionMatrix();
      camera.position.set(hall.x + eye[0] + sway, eye[1], hall.z + eye[2]);
      camera.lookAt(hall.x + look[0], look[1], hall.z + look[2]);
    }
    let gateTimer = 0;
    // 在游览之后登记，所以能盖过它刚摆好的镜头
    const off = view.onFrame((dt) => {
      if ((gateTimer -= dt) <= 0 && !card.classList.contains('hidden')) {
        gateTimer = 0.25;
        paintGate();
      }
      const t = showTime();
      if (t === null) {
        fireworks.points.visible = false;
        light.intensity = 0;
        return;
      }
      if (t > timeline.duration) {
        finish();
        return;
      }
      setSeated(t >= -SEAT && !roam);
      tools.classList.toggle('hidden', t < -SEAT);
      if (seated) film(t);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      fireworks.update(t, {
        pixels: renderer.getDrawingBufferSize(size).y / (2 * half),
        fit: wordFit(t),
        spread: seated ? Math.min(1, half * camera.aspect) : 1, // 竖屏很窄，往中间收，免得都在画面外面
      });
      lightUp(t);

      setText(count, t < 0 && t >= -10 ? String(Math.ceil(-t)) : '');
      // 最后 10 秒倒数用大字，这里只留声音的提示
      const notes = [
        t < -10 ? `距离开场 ${countdownText(-t)}` : '',
        performance.now() < heard ? '刚才响了三声，没听到就检查音量和静音开关' : '',
      ].filter(Boolean);
      if (notes.length) setText(pill, notes.join(' · '));
      pill.classList.toggle('hidden', !notes.length);
      const now = timeline.subtitles.find((s) => t >= s.t && t < s.until);
      if (now) setText(line, now.text);
      line.classList.toggle('on', Boolean(now));
    });

    // ---- 键盘、熄屏、离开再回来 ----
    const MOVES = /^(Key[WASDC]|Arrow\w+|Space|Shift\w+|Tab|Enter)$/;
    /** 看演出时只留走动的按键，免得碰到 N 变成白天、碰到 B 变成鸟瞰 */
    const onKey = (e) => {
      if (!seated || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Escape') setRoam(true);
      if (!MOVES.test(e.code) || (e.code === 'Enter' && e.target === document.body)) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    let lock = null;
    /** 等开场和看演出时不要自动熄屏；浏览器不支持就算了 */
    async function keepAwake() {
      try {
        lock = await navigator.wakeLock?.request('screen');
      } catch {
        // 省电模式下会被拒绝
      }
    }
    const onVisible = () => {
      if (document.hidden) return;
      if (start !== null) keepAwake(); // 切到后台时会被系统收回
      clock.sync(); // 电脑睡眠时计时器可能停过
    };
    document.addEventListener('visibilitychange', onVisible);

    stop = () => {
      off();
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
      sound.dispose();
      fireworks.dispose();
      layer.remove();
      document.body.classList.remove('in-show');
    };
  }

  return {
    begin,
    dispose() {
      stop?.();
      light.removeFromParent();
      light.dispose();
    },
  };
}
