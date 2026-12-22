// 天空、太阳/月亮、云、雾、昼夜、天气和季节。
// 时间是学校当地的钟表时间（0-24），太阳位置按经纬度和日期计算；天气参数见 src/weather/conditions.js。
import * as THREE from 'three';
import { sunDirection, vegetation } from '../weather/solar.js';
import { toParams, PRESETS } from '../weather/conditions.js';
import { CLOUD_GLSL } from './cloudNoise.js';
import { createNightSky } from './nightSky.js';

const C = (h) => new THREE.Color(h);
const { lerp, clamp, smoothstep } = THREE.MathUtils;
// 天顶色 / 地平线色，按太阳高度插值
const SKY = [
  { e: -0.35, top: C('#060b18'), hor: C('#131c33') },
  { e: -0.08, top: C('#16203f'), hor: C('#3a3557') },
  { e: 0.02, top: C('#3f5d8f'), hor: C('#f2a36b') },
  { e: 0.18, top: C('#5d93cf'), hor: C('#cfe0ef') },
  { e: 0.6, top: C('#4f8fd6'), hor: C('#bfdcf3') },
];
const WHITE = C('#ffffff');

function skyAt(e) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i],
      b = SKY[i + 1];
    if (e <= b.e) {
      const t = clamp((e - a.e) / (b.e - a.e), 0, 1);
      return { top: a.top.clone().lerp(b.top, t), hor: a.hor.clone().lerp(b.hor, t) };
    }
  }
  const l = SKY[SKY.length - 1];
  return { top: l.top.clone(), hor: l.hor.clone() };
}

export function createEnvironment(scene, renderer, opts = {}) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // 体素材质、水面、粒子共用的 uniform
  const shared = {
    uNight: { value: 0 },
    uGlowColor: { value: new THREE.Color('#ffd27a') },
    uDetailFar: { value: 220 },
    uTime: { value: 0 },
    uSnow: { value: 0 },
    uWet: { value: 0 },
    uWind: { value: new THREE.Vector2() },
    uSkyHor: { value: new THREE.Color() },
    // 树叶：x 普通落叶树 / y 银杏 / z 花树。uLeafGone 掉叶比例，uLeafTurn 变色比例
    uLeafGone: { value: new THREE.Vector3() },
    uLeafTurn: { value: new THREE.Vector3() },
    uBlossom: { value: 0 },
    uDry: { value: 0 },
    // 细腻画风用：天顶色、太阳方向和颜色、近处树的范围中心、进楼时隐藏的建筑编号
    uSkyTop: { value: new THREE.Color() },
    uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uTreeFocus: { value: new THREE.Vector2(1e9, 1e9) },
    uHide: { value: -1 },
  };
  const smooth = Boolean(opts.smooth);

  // 天空球：渐变、太阳和随风移动的云。星星、月亮在 nightSky.js
  const skyUniforms = {
    uTop: { value: new THREE.Color() },
    uHor: shared.uSkyHor,
    uSunDir: { value: new THREE.Vector3() },
    uNight: shared.uNight,
    uTime: shared.uTime,
    uCloud: { value: 0 },
    uCloudColor: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uDrift: { value: new THREE.Vector2() },
    uHaze: { value: 0 },
    uFlash: { value: 0 },
    uSunVis: { value: 1 },
    uSoft: { value: smooth ? 1 : 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 uTop, uHor, uSunDir, uCloudColor, uCloudShade; uniform float uNight, uHaze, uFlash, uSunVis; varying vec3 vDir;
        ${CLOUD_GLSL}
        void main(){
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHor, uTop, pow(h, 0.55));
          float s = max(dot(dir, uSunDir), 0.0);
          float day = 1.0 - uNight;
          float cover = 0.0; vec3 cc = uCloudColor;
          if (dir.y > 0.015) {
            vec2 cell = cloudCell(dir);
            float n = cloudField(dir, cell), th = cloudThreshold();
            cover = cloudCover(dir, n);
            float lit = fbm(cell + uSunDir.xz * 0.22);
            cc = mix(uCloudColor, uCloudShade, clamp((n - th) * 1.6 + (n - lit) * -1.4 + 0.18, 0.0, 1.0));
            cc += vec3(1.0, 0.75, 0.5) * pow(s, 8.0) * 0.25 * day * uSunVis;
          }
          col += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 4.0 * (1.0 - cover) + pow(s, 12.0) * 0.25) * day * uSunVis;
          col = mix(col, cc, cover * 0.94);
          col = mix(col, uHor, uHaze * (1.0 - h * 0.45));
          col += vec3(0.75, 0.8, 1.0) * uFlash * 0.55;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight('#dfeeff', '#5b6b4a', 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3dc', 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowMapSize ?? 2048, opts.shadowMapSize ?? 2048);
  const R = opts.shadowRange ?? 110;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 900 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  sun.userData.dir = new THREE.Vector3(0, 1, 0);
  scene.add(sun, sun.target);

  scene.fog = new THREE.Fog('#bfdcf3', 500, 4500);
  const nightSky = createNightSky(scene, skyUniforms);

  const place = { lat: 36, lon: 120, utcOffset: 8, day: 120, year: new Date().getFullYear() };
  const state = {
    time: opts.time ?? 10,
    cycle: false,
    cycleHoursPerSecond: 0.1,
    indoor: 0,
    indoorTarget: 0,
    flash: 0,
    nextFlash: 4,
    wall: performance.now(),
    pending: 0,
  };
  let target = toParams(PRESETS.clear.current);
  const now = { ...target, wind: { ...target.wind } };
  const sunDir = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const grey = new THREE.Color();

  function applySeason() {
    const v = vegetation(place.day, place.lat);
    state.season = v.season;
    shared.uLeafGone.value.set(1 - v.leaf, 1 - v.ginkgoLeaf, 1 - v.leaf);
    shared.uLeafTurn.value.set(v.autumn, v.ginkgoGold, v.autumn);
    shared.uBlossom.value = v.blossom;
    shared.uDry.value = v.dry;
  }

  /** 画面里的时刻（UTC 毫秒）：日期 + 当地钟点 */
  const epoch = () => Date.UTC(place.year, 0, place.day) + (state.time - place.utcOffset) * 3600e3;

  function apply() {
    const sd = sunDirection({ ...place, hours: state.time });
    sunDir.set(sd.x, sd.y, sd.z);
    const moon = nightSky.set(epoch(), place.lat, place.lon, sunDir);
    const e = sunDir.y;
    const { top, hor } = skyAt(e);
    // 阴天：天空向灰色靠拢并变暗
    const dull = clamp(now.gloom * 1.15 + now.haze * 0.3, 0, 1);
    // 霾：天空发灰发黄；沙尘：一片橙黄。夜里只剩一点城市反光
    const daylight = smoothstep(e, -0.1, 0.15);
    for (const c of [top, hor]) {
      const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      c.lerp(grey.setRGB(l * 0.98, l, l * 1.04), dull);
      c.multiplyScalar(1 - now.gloom * 0.34 * (0.4 + 0.6 * smoothstep(e, -0.05, 0.2)));
      const b = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      c.lerp(grey.setRGB(b * 1.02, b * 0.97, b * 0.8), now.smog * 0.85).multiplyScalar(1 - now.smog * 0.16);
      c.lerp(grey.setRGB(b * 1.32, b * 0.92, b * 0.46), now.dust * 0.9 * (0.3 + 0.7 * daylight)).multiplyScalar(
        1 - now.dust * 0.12,
      );
    }
    skyUniforms.uTop.value.copy(top);
    shared.uSkyHor.value.copy(hor);
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uCloud.value = now.cloud;
    skyUniforms.uHaze.value = now.haze;
    const sunVis = clamp(
      1 - Math.max(0, now.cloud - 0.5) * 1.5 - now.gloom * 0.6 - now.haze * 0.4 - now.dust * 0.25,
      0,
      1,
    );
    skyUniforms.uSunVis.value = sunVis;
    const night = smoothstep(-e, -0.02, 0.14);
    shared.uNight.value = Math.max(night, now.gloom > 0.6 ? 0.35 : 0); // 暴雨天提前亮灯
    skyUniforms.uCloudColor.value
      .set('#ffffff')
      .lerp(hor, 0.35 + now.gloom * 0.5)
      .multiplyScalar(lerp(1, 0.22, night));
    skyUniforms.uCloudShade.value
      .copy(top)
      .lerp(hor, 0.6)
      .lerp(grey.set('#8d97a6'), 0.45 * (1 - night))
      .multiplyScalar(1 - now.gloom * 0.25);
    scene.fog.color.copy(hor);
    scene.fog.near = now.fogNear;
    scene.fog.far = now.fogFar;
    // 白天用太阳，夜里用月亮（同一盏方向光，换方向和颜色）
    const day = smoothstep(e, -0.03, 0.2);
    if (e > -0.03) {
      sun.color
        .set('#ffb877')
        .lerp(WHITE, smoothstep(e, 0.02, 0.45))
        .lerp(grey.set('#ffcf8a'), now.smog * 0.45)
        .lerp(grey.set('#ff9d4a'), now.dust * 0.7);
      sun.intensity = (0.2 + day * 1.7) * lerp(0.06, 1, sunVis);
      sun.userData.dir.copy(sunDir);
      sun.userData.dir.y = Math.max(sun.userData.dir.y, 0.06); // 太阳贴地时影子不要无限长
      sun.userData.dir.normalize();
    } else {
      // 月光：方向是月亮的真实方向，亮度看月相；没有月亮的晚上只剩一点天光，从头顶照下来
      const up = smoothstep(moon.dir[1], 0.02, 0.25),
        light = up * moon.lit ** 1.5;
      sun.color.set('#9fb7ff');
      sun.intensity = lerp(0.2, 0.55, light) * lerp(0.3, 1, sunVis);
      sun.userData.dir.set(-0.4, 0.8, -0.3).normalize();
      if (light > 0.02) sun.userData.dir.set(moon.dir[0], Math.max(moon.dir[1], 0.12), moon.dir[2]).normalize();
    }
    hemi.color
      .copy(top)
      .lerp(WHITE, 0.35)
      .lerp(grey.set('#5a6c94'), night * 0.5);
    hemi.groundColor
      .set('#4d5a3e')
      .lerp(grey.set('#c8ccd4'), now.snowCover * 0.7)
      .lerp(grey.set('#151a24'), night);
    // 阴天直射光少、散射光多
    // 日出前、日落后的暮光还有不少散射光，不会一下子全黑
    const twilight = smoothstep(e, -0.17, 0.1);
    hemi.intensity = 0.7 + Math.max(day, twilight * 0.8) * (0.5 + (1 - sunVis) * 0.5);
    if (state.indoor > 0) {
      hemi.color.lerp(grey.set('#fff0d8'), state.indoor * 0.7);
      hemi.groundColor.lerp(grey.set('#b7a68f'), state.indoor * 0.8);
      hemi.intensity = lerp(hemi.intensity, Math.max(0.85, hemi.intensity), state.indoor);
    }
    renderer.toneMappingExposure = 0.92 - night * (opts.nightDim ?? 0.2);
    if (smooth) {
      // 阳光更暖更亮，暗部由蓝天补光，影子偏蓝而不发黑
      sun.intensity *= 1.75;
      hemi.intensity *= 1.75 + night * 1.1;
      hemi.color.lerp(grey.set('#a9ccff'), 0.45 * (1 - night) * (1 - now.gloom));
      hemi.groundColor.lerp(grey.set('#c9b48c'), 0.55 * (1 - night) * (1 - now.snowCover));
    }
    shared.uSkyTop.value.copy(top);
    shared.uSunDirW.value.copy(sun.userData.dir);
    shared.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.32);
    shared.uSnow.value = now.snowCover;
    shared.uWet.value = now.wet;
    shared.uWind.value.set(now.wind.x, now.wind.z);
  }

  applySeason();
  apply();
  return {
    shared,
    sun,
    hemi,
    sky,
    sunDir,
    /** 当前（过渡中的）天气参数，粒子系统读它 */
    params: now,
    get time() {
      return state.time;
    },
    get season() {
      return state.season;
    },
    get day() {
      return place.day;
    },
    get epoch() {
      return epoch();
    },
    /** 学校的经纬度、时区和日期 */
    get place() {
      return place;
    },
    nightSky,
    /** 星表是单独下载的，到了再放上去 */
    setStars(raw) {
      nightSky.setStars(raw);
      apply();
    },
    setTime(t) {
      state.time = ((t % 24) + 24) % 24;
      apply();
    },
    /** 学校位置、时区和日期（一年中的第几天）：决定太阳轨迹和季节 */
    setPlace(p) {
      Object.assign(place, p);
      applySeason();
      apply();
    },
    /** 目标天气；immediate 时不做过渡 */
    setWeather(params, immediate = false) {
      target = params;
      if (immediate) {
        Object.assign(now, params, { wind: { ...params.wind } });
        apply();
      }
    },
    setIndoor(on) {
      state.indoorTarget = on ? 1 : 0;
    },
    setCycle(on) {
      state.cycle = on;
    },
    get cycle() {
      return state.cycle;
    },
    get night() {
      return shared.uNight.value;
    },
    /** 每帧调用：推进时间和天气过渡，让阴影相机跟随焦点（按纹素取整，避免阴影抖动） */
    update(dt, targetPos) {
      shared.uTime.value += dt;
      const k = 1 - Math.exp(-dt * 1.2);
      let moving = false;
      for (const key of Object.keys(now)) {
        if (key === 'wind') {
          now.wind.x = lerp(now.wind.x, target.wind.x, k);
          now.wind.z = lerp(now.wind.z, target.wind.z, k);
          continue;
        }
        const d = target[key] - now[key];
        const eps = key.startsWith('fog') ? 0.5 : 0.002;
        if (Math.abs(d) > eps) {
          now[key] += d * k;
          moving = true;
        } else now[key] = target[key];
      }
      if (state.indoor !== state.indoorTarget) {
        state.indoor =
          Math.abs(state.indoorTarget - state.indoor) < 0.02
            ? state.indoorTarget
            : lerp(state.indoor, state.indoorTarget, 1 - Math.exp(-dt * 6));
        moving = true;
      }
      // 时钟按真实速度走（切到别的标签页再回来也对得上），太阳每半分钟重算一次就够
      const wall = performance.now(),
        real = (wall - state.wall) / 3600e3;
      state.wall = wall;
      state.time = (state.time + (state.cycle ? dt * state.cycleHoursPerSecond : real)) % 24;
      state.pending += real;
      if (state.cycle || state.pending > 1 / 120) {
        state.pending = 0;
        moving = true;
      }
      if (moving) apply();
      skyUniforms.uDrift.value.x -= now.wind.x * dt * 0.0022;
      skyUniforms.uDrift.value.y -= now.wind.z * dt * 0.0022;
      // 闪电：随机间隔，亮一下再暗一下
      state.flash = Math.max(0, state.flash - dt * 4);
      if (now.thunder > 0.5) {
        state.nextFlash -= dt;
        if (state.nextFlash <= 0) {
          state.flash = 1;
          state.nextFlash = Math.random() < 0.4 ? 0.18 : 4 + Math.random() * 9;
        }
      }
      skyUniforms.uFlash.value = state.flash;

      focus.copy(targetPos);
      const texel = (2 * R) / sun.shadow.mapSize.x;
      focus.x = Math.round(focus.x / texel) * texel;
      focus.z = Math.round(focus.z / texel) * texel;
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sun.userData.dir, 400);
      sky.position.copy(targetPos);
      nightSky.update(targetPos, renderer);
    },
    dispose() {
      nightSky.dispose();
      for (const o of [sky, hemi, sun, sun.target]) o.removeFromParent();
      sky.geometry.dispose();
      sky.material.dispose();
      hemi.dispose();
      sun.dispose(); // 连同阴影贴图
    },
  };
}
