// 雨、雪、水花和飘落的树叶。粒子固定在镜头周围的一个盒子里循环，位置全部在顶点着色器里算，CPU 开销很小。
import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { SIZE } from './heightMap.js';

const BOX = 56,
  TALL = 34;

const COMMON = `
uniform float uTime, uAmount; uniform vec3 uCam; uniform vec2 uWind; uniform sampler2D uHeight; uniform vec2 uHeightOrigin;
varying float vFade; varying float vKind;
float roofAt(vec2 p){ return texture2D(uHeight, (floor(p - uHeightOrigin) + 0.5) / ${SIZE}.0).r * 255.0; }
// 把 0-1 的随机位置包到镜头周围
vec3 wrapBox(vec3 seed, vec3 drift){
  vec3 box = vec3(${BOX}.0, ${TALL}.0, ${BOX}.0);
  vec3 p = seed * box + drift;
  return mod(p - uCam + box * 0.5, box) + uCam - box * 0.5;
}`;

/** density：粒子数量的比例，手机上少画一些；round：雪花和水花画成圆的（细腻画风） */
export function createPrecipitation(scene, heightMap, shared, density = 1, round = false) {
  const rng = mulberry32(20261222);
  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uCam: { value: new THREE.Vector3() },
    uHeight: { value: heightMap.texture },
    uHeightOrigin: { value: heightMap.origin },
    uTint: { value: new THREE.Color() },
  };
  const seeds = (full, copies = 1) => {
    const n = Math.round(full * density);
    const pos = new Float32Array(n * copies * 3),
      end = new Float32Array(n * copies),
      rank = new Float32Array(n * copies);
    for (let i = 0; i < n; i++) {
      const s = [rng(), rng(), rng()],
        r = rng();
      for (let c = 0; c < copies; c++) {
        const k = i * copies + c;
        pos.set(s, k * 3);
        end[k] = c;
        rank[k] = r;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('end', new THREE.BufferAttribute(end, 1));
    g.setAttribute('rank', new THREE.BufferAttribute(rank, 1));
    return g;
  };
  const layer = (Kind, geo, vertex, fragment) => {
    const amount = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...uniforms, uAmount: amount },
      vertexShader: `attribute float end; attribute float rank; ${COMMON}\nvoid main(){ ${vertex} }`,
      fragmentShader: `uniform vec3 uTint; varying float vFade; varying float vKind; void main(){ ${fragment}\n #include <colorspace_fragment>\n }`,
    });
    const obj = new Kind(geo, mat);
    obj.frustumCulled = false;
    obj.visible = false;
    obj.renderOrder = 3;
    scene.add(obj);
    return {
      obj,
      set(v) {
        amount.value = v;
        obj.visible = v > 0.01;
      },
    };
  };
  const dot = round ? 'if (length(gl_PointCoord - 0.5) > 0.5) discard; ' : '';
  const leaf = round
    ? 'vec2 lq = gl_PointCoord - 0.5; float la = vKind * 6.283; lq = mat2(cos(la), sin(la), -sin(la), cos(la)) * lq; if (abs(lq.y) > 0.26 * (1.0 - lq.x * lq.x * 4.0)) discard; '
    : '';
  const HIDE = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vFade = 0.0; vKind = 0.0; return;';

  const rain = layer(
    THREE.LineSegments,
    seeds(11000, 2),
    `
    if (rank > uAmount) { ${HIDE} }
    float speed = 19.0 + rank * 6.0;
    vec3 vel = vec3(uWind.x * 0.55, -speed, uWind.y * 0.55);
    vec3 p = wrapBox(position, vel * uTime);
    if (p.y < roofAt(p.xz)) { ${HIDE} }
    p -= vel * end * 0.034;
    vFade = (1.0 - smoothstep(12.0, 28.0, distance(p.xz, uCam.xz))) * (1.0 - end * 0.7); vKind = 0.0;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);`,
    'gl_FragColor = vec4(uTint * 1.15 + 0.10, vFade * 0.42);',
  );

  const splash = layer(
    THREE.Points,
    seeds(1600),
    `
    if (rank > uAmount) { ${HIDE} }
    float t = uTime * 2.6 + rank * 91.0; float life = fract(t); float n = floor(t);
    vec3 s = fract(position + vec3(n * 0.137, 0.0, n * 0.271));
    vec3 p = wrapBox(s, vec3(0.0));
    p.y = roofAt(p.xz) + 0.04 + life * (1.0 - life) * 0.5;
    vFade = (1.0 - life) * (1.0 - smoothstep(10.0, 24.0, distance(p.xz, uCam.xz))); vKind = 0.0;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = 34.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv;`,
    `${dot}gl_FragColor = vec4(uTint * 1.2 + 0.12, vFade * 0.55);`,
  );

  const snow = layer(
    THREE.Points,
    seeds(6500),
    `
    if (rank > uAmount) { ${HIDE} }
    vec3 vel = vec3(uWind.x * 0.5, -1.5 - rank * 1.1, uWind.y * 0.5);
    vec3 p = wrapBox(position, vel * uTime);
    p.x += sin(uTime * 0.9 + position.z * 40.0) * 0.35; p.z += cos(uTime * 0.7 + position.x * 40.0) * 0.35;
    if (p.y < roofAt(p.xz)) { ${HIDE} }
    vFade = 1.0 - smoothstep(14.0, 28.0, distance(p.xz, uCam.xz)); vKind = 0.0;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp((46.0 + rank * 40.0) / max(1.0, -mv.z), 1.5, 14.0); gl_Position = projectionMatrix * mv;`,
    `${dot}gl_FragColor = vec4(vec3(0.55) + uTint * 0.45, vFade * 0.9);`,
  );

  // 秋天落叶（黄）、春天花瓣（粉），数量很少，只做气氛
  const leaves = layer(
    THREE.Points,
    seeds(420),
    `
    if (rank > uAmount) { ${HIDE} }
    vec3 vel = vec3(uWind.x * 0.4, -0.9 - rank * 0.6, uWind.y * 0.4);
    vec3 p = wrapBox(position, vel * uTime);
    p.x += sin(uTime * 1.6 + position.z * 60.0) * 0.9; p.z += cos(uTime * 1.3 + position.x * 60.0) * 0.9;
    if (p.y < roofAt(p.xz)) { ${HIDE} }
    vFade = 1.0 - smoothstep(16.0, 28.0, distance(p.xz, uCam.xz)); vKind = fract(rank * 37.0);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = (62.0 + sin(uTime * 5.0 + rank * 99.0) * 26.0) / max(1.0, -mv.z); gl_Position = projectionMatrix * mv;`,
    `${leaf}gl_FragColor = vec4(uTint * (0.75 + vKind * 0.5), vFade);`,
  );
  leaves.obj.material.uniforms.uTint = { value: new THREE.Color() };

  return {
    update(camera, env) {
      const p = env.params;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uTint.value.copy(shared.uSkyHor.value);
      rain.set(p.rain);
      splash.set(p.rain);
      snow.set(p.snow);
      const petals = shared.uBlossom.value;
      const turning = shared.uLeafTurn.value.y * (1 - shared.uLeafGone.value.y);
      leaves.set(p.rain > 0.3 ? 0 : Math.max(petals, turning) * 0.8);
      leaves.obj.material.uniforms.uTint.value
        .set(petals > turning ? '#f3b9c8' : '#dca11d')
        .multiplyScalar(1 - env.night * 0.75);
    },
    dispose() {
      for (const l of [rain, splash, snow, leaves]) {
        scene.remove(l.obj);
        l.obj.geometry.dispose();
        l.obj.material.dispose();
      }
    },
  };
}
