// 上下课铃：用 WebAudio 合成的钟声，不用音频文件。要等用户点过页面后浏览器才允许出声。
const KEY = 'class-bell';
let ctx = null;

export const bellOn = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};
export function setBell(on) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* 存不了就只在这次有效 */
  }
}

/** 一声钟：几个不成整数倍的泛音，高的衰减快 */
function strike(out, freq, at, len) {
  for (const [ratio, gain, k] of [
    [1, 0.5, 1],
    [2, 0.32, 0.7],
    [2.76, 0.16, 0.45],
    [5.4, 0.07, 0.25],
  ]) {
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.frequency.value = freq * ratio;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len * k);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + len * k + 0.05);
  }
}

/** @param {'上课'|'下课'} type 上课是四声一组的两遍，下课是由高到低一遍 */
export async function ring(type, volume = 0.16) {
  if (!bellOn()) return false;
  const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctx) return false;
  ctx ??= new Ctx();
  if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
  if (ctx.state !== 'running') return false;
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  const E5 = 659.3,
    C5 = 523.3,
    D5 = 587.3,
    G4 = 392,
    t0 = ctx.currentTime + 0.05;
  const notes = type === '上课' ? [E5, C5, D5, G4, G4, D5, E5, C5] : [G4 * 2, E5, C5, G4];
  notes.forEach((f, i) => strike(out, f, t0 + i * 0.62 + (i > 3 ? 0.4 : 0), i % 4 === 3 ? 2.6 : 1.7));
  setTimeout(() => out.disconnect(), 9000);
  return true;
}
