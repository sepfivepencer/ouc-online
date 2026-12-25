// 演出的声音：伴奏、旋律和炸开的声响都用 WebAudio 现场合成，不用下载音频文件，也没有版权问题。
// 声音按音频时钟提前排好，画面偶尔卡一下也不会断。

/** 提前多少秒把声音排进去。切到别的标签页时定时器一秒才跑一次，所以要大于 1 */
const AHEAD = 1.6;
/** 炸开以后多久听到响声（秒）。真实距离要 0.6 秒，会和音乐对不上，取短一点 */
const BOOM_DELAY = 0.22;

const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** 一段噪声；shape(秒) 是音量随时间的变化 */
function noise(ctx, seconds, shape, channels = 1) {
  const buffer = ctx.createBuffer(channels, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  for (let c = 0; c < channels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * shape(i / ctx.sampleRate);
  }
  return buffer;
}

/**
 * @param {BaseAudioContext} ctx
 * @param {{notes:object[], bursts:object[]}} timeline
 */
export function createScore(ctx, { notes, bursts }) {
  const master = ctx.createGain(),
    limiter = ctx.createDynamicsCompressor();
  master.gain.value = 0.8;
  limiter.threshold.value = -14;
  limiter.ratio.value = 14;
  limiter.attack.value = 0.002;
  master.connect(limiter).connect(ctx.destination);
  const music = ctx.createGain(),
    room = ctx.createConvolver(),
    wet = ctx.createGain();
  music.gain.value = 0.95;
  room.buffer = noise(ctx, 2.4, (t) => Math.exp(-t * 2.6), 2);
  wet.gain.value = 0.26;
  music.connect(master);
  room.connect(wet).connect(master);

  const hiss = noise(ctx, 2, () => 1);
  // 噼啪声：很多个很短的脆响
  const crackle = noise(ctx, 1.6, () => 0);
  {
    const d = crackle.getChannelData(0);
    for (let n = 0; n < 70; n++) {
      const at = Math.floor((0.15 + 0.85 * Math.random() ** 0.8) * (d.length - 400)),
        loud = 0.3 + 0.7 * Math.random();
      for (let i = 0; i < 260; i++) d[at + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / 45);
    }
  }

  /** 音量：attack 秒内升到 peak，再用 decay 秒落到听不见 */
  function envelope(at, attack, peak, decay) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    return g;
  }
  function tone(type, hz, at, stop, out, detune = 0) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    o.detune.value = detune;
    o.connect(out);
    o.start(at);
    o.stop(stop);
    return o;
  }
  function filter(type, hz, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  const voices = {
    /** 八音盒 */
    bell(at, { midi, len, gain }) {
      const f = freq(midi),
        g = envelope(at, 0.004, gain * 0.32, len + 1),
        bright = envelope(at, 0.002, gain * 0.08, 0.35),
        stop = at + len + 1.1;
      tone('sine', f, at, stop, g);
      tone('sine', f * 2.01, at, stop, bright);
      tone('sine', f * 4.2, at, stop, bright);
      for (const e of [g, bright]) {
        e.connect(music);
        e.connect(room);
      }
    },
    pluck(at, { midi, len, gain }) {
      const g = envelope(at, 0.006, gain * 0.26, len),
        soft = filter('lowpass', 2600);
      tone('triangle', freq(midi), at, at + len + 0.1, soft);
      soft.connect(g);
      g.connect(music);
      g.connect(room);
    },
    pad(at, { midi, len, gain }) {
      const g = ctx.createGain(),
        soft = filter('lowpass', 1100, 0.3),
        rise = Math.min(0.5, len * 0.3),
        stop = at + len + 0.7;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain * 0.09, at + rise);
      g.gain.setValueAtTime(gain * 0.09, at + len);
      g.gain.linearRampToValueAtTime(0, stop);
      for (const cents of [-7, 6]) tone('sawtooth', freq(midi), at, stop, soft, cents);
      soft.connect(g);
      g.connect(music);
      g.connect(room);
    },
    bass(at, { midi, len, gain }) {
      const g = envelope(at, 0.012, gain * 0.4, len);
      tone('triangle', freq(midi), at, at + len + 0.1, g);
      tone('sine', freq(midi) * 2, at, at + len + 0.1, g); // 手机喇叭放不出低音，靠高八度听见
      g.connect(music);
    },
    kick(at, { gain }) {
      const g = envelope(at, 0.003, gain * 0.7, 0.24),
        o = tone('sine', 130, at, at + 0.3, g);
      o.frequency.setValueAtTime(130, at);
      o.frequency.exponentialRampToValueAtTime(46, at + 0.12);
      g.connect(music);
    },
  };

  function boom(at, { x, size, kind }) {
    const power = kind === 'word' ? 0.45 : Math.min(1, size / 62),
      pan = ctx.createStereoPanner(),
      g = envelope(at, 0.004, 0.6 * power, 1 + power * 0.7),
      low = filter('lowpass', 1500),
      src = ctx.createBufferSource();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, x / 170));
    low.frequency.setValueAtTime(1800, at);
    low.frequency.exponentialRampToValueAtTime(140, at + 0.7);
    src.buffer = hiss;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    src.connect(low).connect(g).connect(pan);
    src.start(at, Math.random() * 0.2, 1.7);
    const thump = envelope(at, 0.004, 0.45 * power, 0.45),
      o = tone('sine', 82, at, at + 0.6, thump);
    o.frequency.setValueAtTime(82, at);
    o.frequency.exponentialRampToValueAtTime(34, at + 0.4);
    thump.connect(pan);
    pan.connect(master);
    pan.connect(room);
    if (kind === 'crackle' || kind === 'willow') {
      const c = ctx.createBufferSource(),
        cg = ctx.createGain();
      c.buffer = crackle;
      c.playbackRate.value = 0.8 + Math.random() * 0.5;
      cg.gain.value = kind === 'crackle' ? 0.3 : 0.1;
      c.connect(cg).connect(pan);
      c.start(at + 0.75);
    }
  }
  /** 升空时「咻」的一声，很轻 */
  function whoosh(at, { x }) {
    const src = ctx.createBufferSource(),
      band = filter('bandpass', 700, 5),
      g = ctx.createGain(),
      pan = ctx.createStereoPanner();
    src.buffer = hiss;
    band.frequency.setValueAtTime(600, at);
    band.frequency.exponentialRampToValueAtTime(2300, at + 1.1);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.07, at + 0.5);
    g.gain.linearRampToValueAtTime(0, at + 1.15);
    pan.pan.value = Math.max(-0.8, Math.min(0.8, x / 170));
    src.connect(band).connect(g).connect(pan).connect(master);
    src.start(at, 0, 1.2);
  }

  const cues = [
    ...notes.map((n) => ({ t: n.t, play: (at) => voices[n.voice](at, n) })),
    ...bursts.map((b) => ({ t: b.t + BOOM_DELAY, play: (at) => boom(at, b) })),
    ...bursts
      .filter((b, i) => b.kind !== 'word' && i % 3 === 0)
      .map((b) => ({ t: b.t - 1.2, play: (at) => whoosh(at, b) })),
  ].sort((a, b) => a.t - b.t);
  let next = 0;

  return {
    master,
    voices,
    /** 从演出的第 t 秒接着放：之前的声音跳过 */
    seek(t) {
      next = cues.findIndex((c) => c.t >= t);
      if (next < 0) next = cues.length;
    },
    /** 把 ahead 秒内的声音排好 @param {number} t 演出时间（秒） */
    schedule(t, ahead = AHEAD) {
      const zero = ctx.currentTime - t;
      for (; next < cues.length && cues[next].t < t + ahead; next++) {
        const at = zero + cues[next].t;
        if (at >= ctx.currentTime - 0.05) cues[next].play(Math.max(at, ctx.currentTime));
      }
    },
  };
}

/**
 * 真正出声的那一层。浏览器规定要等人点过页面才能出声，所以在点「入场」的那一下里调用 open()。
 * @param {()=>number|null} showTime 演出时间（秒），还没开始也可以是负数；null 表示没有在演
 */
export function createSound(timeline, showTime) {
  const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  let ctx = null,
    score = null,
    timer = 0,
    muted = false,
    last = null;
  const tick = () => {
    const t = showTime();
    if (t === null || ctx.state !== 'running') {
      last = null;
      return;
    }
    // 刚开始、从后台回来、重看：重新对一次位置
    if (last === null || t < last || t > last + AHEAD * 2) score.seek(t);
    last = t;
    score.schedule(t);
  };
  const onVisible = () => {
    if (!document.hidden && ctx?.state !== 'running') ctx?.resume().catch(() => {});
  };
  return {
    /** 打开声音，放三个音让人确认听得到 @returns {boolean} 浏览器支不支持 */
    open() {
      if (!Ctx) return false;
      if (ctx) return true;
      // iPhone 拨到静音时，网页的合成音默认也没声音；说明这是在放音乐就有了（Safari 16.4 起）
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      ctx = new Ctx();
      ctx.resume().catch(() => {});
      score = createScore(ctx, timeline);
      [72, 76, 79].forEach((midi, i) =>
        score.voices.bell(ctx.currentTime + 0.1 + i * 0.16, { midi, len: 0.7, gain: 0.9 }),
      );
      timer = setInterval(tick, 200);
      document.addEventListener('visibilitychange', onVisible);
      return true;
    },
    get muted() {
      return muted;
    },
    setMuted(on) {
      muted = on;
      score?.master.gain.setTargetAtTime(on ? 0 : 0.8, ctx.currentTime, 0.05);
    },
    dispose() {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      ctx?.close().catch(() => {});
    },
  };
}
