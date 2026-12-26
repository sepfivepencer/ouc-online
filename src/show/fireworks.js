// 烟花的画法：整场的火星放在一个 Points 里，只画一次。每颗火星只记住从哪里、什么时候、往哪边飞，
// 某一秒在哪里由显卡按「演出时间」直接算出来，所以跳到任何一秒都对得上，CPU 几乎不用管。
import * as THREE from 'three';
import { mulberry32 } from '../engine/rng.js';
import { KINDS } from './timeline.js';
import { textDots } from './skyText.js';

/** 每颗火星多画几个慢半拍的自己，连起来就是尾巴 */
const COPIES = 6,
  WORD_COPIES = 2;
/** 升空要几秒、尾迹有多少点 */
const RISE = 1.25,
  RISE_DOTS = 46;
/** 每个点占几个数：位置 3、速度 3、时间 4、运动 4、尾巴 2 */
const FLOATS = 16;

const vertexShader = `
attribute vec3 vel, col; attribute vec4 tm, form; attribute vec2 k;
uniform float uT, uPx, uFit, uSpread;
varying vec3 vC;
void main(){
  float tail = k.x, word = k.y;
  float age = uT - tm.x - tail * form.w, q = age / tm.y;
  if (age < 0.0 || q > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float fit = mix(1.0, uFit, word), open = 1.0 - exp(-age * form.x);
  vec3 p = vec3(position.x * uSpread, position.yz) + vel * fit * open;
  p.y -= form.y * age * age;
  float blink = 0.5 + 0.5 * sin(uT * 31.0 + tm.z * 90.0);
  float fade = mix(1.0 - pow(q, 1.7), 1.0 - smoothstep(0.62, 1.0, q), word);
  float a = fade * (1.0 - tail) * mix(1.0, blink, tm.w * smoothstep(0.35, 0.7, q));
  // 刚炸开时所有火星挤在一点，叠起来会白得刺眼：先压暗，散开了再亮
  a *= mix(0.12, 1.0, smoothstep(0.05, 0.5, open));
  // 刚炸开是白的，很快露出颜色
  vec3 c = mix(vec3(1.0), col, smoothstep(0.0, mix(0.16, 0.08, word), q));
  vC = c * a * form.z * (2.6 - 1.2 * q);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = max(1.5, uPx * 2.0 * mix(1.0, 1.1 * max(fit, 0.45), word) * (1.0 - tail * 0.6) / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const fragmentShader = `
varying vec3 vC;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(vC * smoothstep(1.0, 0.0, d), 1.0);
}`;

/** @param {object[]} bursts buildTimeline 的 bursts，已经按时间排好 */
export function createFireworks(bursts) {
  const rng = mulberry32(120);
  const data = [],
    colors = [];
  /** 每发烟花从第几个点开始，以及哪段时间在画面里 */
  const spans = [];
  const put = (p, v, c, [born, life, seed, sparkle], [drag, gravity, gain, tail], copy, word) => {
    data.push(p[0], p[1], p[2], v[0], v[1], v[2], born, life, seed, sparkle, drag, gravity, gain, tail, copy, word);
    colors.push(c.r * 255, c.g * 255, c.b * 255, 255);
  };
  const c1 = new THREE.Color(),
    c2 = new THREE.Color(),
    ember = new THREE.Color('#ffc98a');

  for (const b of bursts) {
    const from = data.length / FLOATS,
      kind = KINDS[b.kind],
      word = b.kind === 'word' ? 1 : 0;
    c1.set(b.color);
    c2.set(b.color2);
    const at = [b.x, b.y, b.z],
      form = [kind.drag, kind.gravity, kind.gain, kind.tail];
    if (!word)
      // 升空：沿路留下一串很快熄灭的火星，越往上越慢
      for (let i = 0; i < RISE_DOTS; i++) {
        const s = (i + rng()) / RISE_DOTS,
          up = 1 - (1 - s) ** 2;
        put(
          [b.x * (0.8 + 0.2 * up), 6 + (b.y - 6) * up, b.z],
          [(rng() - 0.5) * 2.5, -2 * rng(), (rng() - 0.5) * 2.5],
          ember,
          [b.t - RISE * (1 - s), 0.35 + rng() * 0.5, rng(), 1],
          [2, 1.5, 0.9, 0],
          0,
          0,
        );
      }
    const tilt = rng() * Math.PI,
      lean = 0.35 + rng() * 0.9;
    const dots = word ? textDots(b.text) : null,
      n = dots?.length ?? kind.n;
    for (let i = 0; i < n; i++) {
      let v;
      if (dots) v = dots[i];
      else if (b.kind === 'ring') {
        const a = (i / n) * Math.PI * 2,
          x = Math.cos(a) * b.size,
          y = Math.sin(a) * b.size;
        v = [
          x * Math.cos(tilt) - y * Math.sin(lean) * Math.sin(tilt),
          y * Math.cos(lean),
          x * Math.sin(tilt) + y * Math.sin(lean) * Math.cos(tilt),
        ];
      } else {
        const u = rng() * 2 - 1,
          a = rng() * Math.PI * 2,
          r = Math.sqrt(1 - u * u),
          s = b.size * (0.6 + 0.4 * Math.cbrt(rng()));
        v = [r * Math.cos(a) * s, u * s, r * Math.sin(a) * s];
      }
      const c = rng() < 0.35 ? c2 : c1,
        time = [b.t, kind.life * (word ? 1 : 0.8 + 0.2 * rng()), rng(), kind.sparkle],
        copies = word ? WORD_COPIES : COPIES;
      for (let k = 0; k < copies; k++) put(at, v, c, time, form, k / copies, word);
    }
    spans.push({ from, to: data.length / FLOATS, start: b.t - RISE, stop: b.t + kind.life + kind.tail });
  }

  const geometry = new THREE.BufferGeometry(),
    buffer = new THREE.InterleavedBuffer(new Float32Array(data), FLOATS);
  const attr = (name, size, offset) =>
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
  attr('position', 3, 0);
  attr('vel', 3, 3);
  attr('tm', 4, 6);
  attr('form', 4, 10);
  attr('k', 2, 14);
  geometry.setAttribute('col', new THREE.BufferAttribute(new Uint8Array(colors), 4, true));
  const uniforms = { uT: { value: -1e3 }, uPx: { value: 1 }, uFit: { value: 1 }, uSpread: { value: 1 } };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.name = 'fireworks';

  return {
    points,
    count: data.length / FLOATS,
    /**
     * @param {number} t 演出时间（秒）
     * @param {{pixels:number, fit:number, spread:number}} size pixels：1 米外的 1 米有多少像素；fit：字缩小多少才放得进画面；spread：左右收拢多少
     */
    update(t, { pixels, fit, spread }) {
      uniforms.uT.value = t;
      uniforms.uPx.value = pixels;
      uniforms.uFit.value = fit;
      uniforms.uSpread.value = spread;
      // 只让显卡处理正在亮着的几发
      let from = Infinity,
        to = 0;
      for (const s of spans)
        if (t >= s.start && t <= s.stop) {
          from = Math.min(from, s.from);
          to = Math.max(to, s.to);
        }
      points.visible = to > 0;
      if (to) geometry.setDrawRange(from, to - from);
    },
    dispose() {
      points.removeFromParent();
      geometry.dispose();
      points.material.dispose();
    },
  };
}
