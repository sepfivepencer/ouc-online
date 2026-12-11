// 天空、太阳/月亮、雾和昼夜变化。time 为一天中的小时数（0-24）。
import * as THREE from 'three';

const C = (h) => new THREE.Color(h);
// 天顶色 / 地平线色，按太阳高度插值
const SKY = [
  { e: -0.35, top: C('#060b18'), hor: C('#131c33') },
  { e: -0.08, top: C('#16203f'), hor: C('#3a3557') },
  { e: 0.02, top: C('#3f5d8f'), hor: C('#f2a36b') },
  { e: 0.18, top: C('#5d93cf'), hor: C('#cfe0ef') },
  { e: 0.6, top: C('#4f8fd6'), hor: C('#bfdcf3') }
];

function skyAt(e) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i], b = SKY[i + 1];
    if (e <= b.e) {
      const t = THREE.MathUtils.clamp((e - a.e) / (b.e - a.e), 0, 1);
      return { top: a.top.clone().lerp(b.top, t), hor: a.hor.clone().lerp(b.hor, t) };
    }
  }
  const l = SKY[SKY.length - 1];
  return { top: l.top.clone(), hor: l.hor.clone() };
}

export function createEnvironment(scene, renderer, opts = {}) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const shared = {
    uNight: { value: 0 },
    uGlowColor: { value: new THREE.Color('#ffd27a') },
    uDetailFar: { value: 220 }
  };

  // 天空球
  const skyUniforms = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uNight: shared.uNight };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunDir; uniform float uNight; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHor, uTop, pow(h, 0.55));
          float s = max(dot(normalize(vDir), uSunDir), 0.0);
          col += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.25) * (1.0 - uNight);
          vec3 q = floor(vDir * 420.0);
          float star = step(0.9975, hash(q)) * smoothstep(0.05, 0.4, vDir.y) * uNight;
          col += vec3(star);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`
    })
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
  scene.add(sun, sun.target);

  scene.fog = new THREE.Fog('#bfdcf3', 250, 1300);

  const state = { time: opts.time ?? 10, cycle: false, cycleHoursPerSecond: 0.1 };
  const sunDir = new THREE.Vector3();
  const focus = new THREE.Vector3();

  function apply() {
    // 太阳从东（+x）升起，正午在南（+z）上方
    const a = ((state.time - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(a) * 0.95;
    sunDir.set(Math.cos(a), elev, 0.45).normalize();
    const e = sunDir.y;
    const { top, hor } = skyAt(e);
    skyUniforms.uTop.value.copy(top);
    skyUniforms.uHor.value.copy(hor);
    skyUniforms.uSunDir.value.copy(sunDir);
    scene.fog.color.copy(hor);
    const night = THREE.MathUtils.smoothstep(-e, -0.02, 0.14);
    shared.uNight.value = night;
    // 白天用太阳，夜里用月亮（同一盏方向光，换方向和颜色）
    const day = THREE.MathUtils.smoothstep(e, -0.03, 0.2);
    if (e > -0.03) {
      sun.color.set('#ffe9c7').lerp(new THREE.Color('#ffffff'), THREE.MathUtils.smoothstep(e, 0.05, 0.5));
      sun.intensity = 0.2 + day * 1.7;
      sun.userData.dir = sunDir.clone();
    } else {
      sun.color.set('#9fb7ff');
      sun.intensity = 0.35;
      sun.userData.dir = new THREE.Vector3(-0.4, 0.8, -0.3).normalize();
    }
    hemi.color.copy(top).lerp(new THREE.Color('#ffffff'), 0.35);
    hemi.groundColor.set('#4d5a3e').lerp(new THREE.Color('#151a24'), night);
    hemi.intensity = 0.3 + day * 0.55;
    renderer.toneMappingExposure = 0.92 - night * 0.2;
  }

  apply();
  return {
    shared, sun, hemi, sky,
    get time() { return state.time; },
    setTime(t) { state.time = ((t % 24) + 24) % 24; apply(); },
    setCycle(on) { state.cycle = on; },
    get cycle() { return state.cycle; },
    get night() { return shared.uNight.value; },
    /** 每帧调用：推进时间，让阴影相机跟随焦点（按纹素取整，避免阴影抖动） */
    update(dt, target) {
      if (state.cycle) { state.time = (state.time + dt * state.cycleHoursPerSecond) % 24; apply(); }
      focus.copy(target);
      const texel = (2 * R) / sun.shadow.mapSize.x;
      focus.x = Math.round(focus.x / texel) * texel;
      focus.z = Math.round(focus.z / texel) * texel;
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sun.userData.dir, 400);
      sky.position.copy(target);
    }
  };
}
