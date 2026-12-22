// 真实星空：星表里的 5000 颗星、四颗行星、按真实位置和月相画的月亮、飞过头顶的空间站。
// 都画在天空球上，跟着镜头走；被云、霾和地面建筑挡住。
import * as THREE from 'three';
import { CLOUD_GLSL } from './cloudNoise.js';
import { decodeStars, planetsAt, skyMatrix, moonAt } from '../weather/astro.js';

const DIST = 3800;
const MOON_SIZE = 0.021; // 角半径（弧度）。真实月亮只有它的五分之一大，照真实画在屏幕上只剩几个像素

/** 色指数 B-V -> 颜色（蓝白到橙红，饱和度收一点） */
function starColour(bv) {
  const t = Math.min(1, Math.max(0, (bv + 0.3) / 2));
  return [0.72 + t * 0.34, 0.84 + 0.12 * Math.sin(t * 3.1) - t * 0.16, 1.12 - t * 0.62];
}

/**
 * @param {THREE.Scene} scene
 * @param {Record<string, {value:any}>} skyUniforms 天空着色器的 uniform：云量、漂移、霾、夜晚程度
 */
export function createNightSky(scene, skyUniforms) {
  const group = new THREE.Group();
  group.name = 'night-sky';
  scene.add(group);
  const share = Object.fromEntries(
    ['uCloud', 'uSoft', 'uDrift', 'uHaze', 'uNight', 'uSunDir'].map((k) => [k, skyUniforms[k]]),
  );
  const uniforms = { ...share, uSky: { value: new THREE.Matrix3() }, uScale: { value: 1 }, uLimit: { value: 6 } };
  const PLANET_N = 4;

  // ---- 星星和行星 ----
  let stars = null,
    last = null,
    info = null;
  function setStars(raw) {
    const s = decodeStars(raw),
      n = s.mag.length + PLANET_N;
    const v = new Float32Array(n * 3),
      look = new Float32Array(n * 4);
    v.set(s.v, PLANET_N * 3);
    for (let i = 0; i < s.mag.length; i++) look.set([...starColour(s.bv[i]), s.mag[i]], (i + PLANET_N) * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.setAttribute('look', new THREE.BufferAttribute(look, 4));
    stars = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        vertexShader: `attribute vec4 look; uniform mat3 uSky; uniform float uScale, uLimit, uHaze, uNight; varying vec3 vCol; varying float vA;
        ${CLOUD_GLSL}
        void main(){
          vec3 dir = uSky * position;
          float mag = look.w;
          // 越低穿过的大气越厚，越暗；霾、月光、城市灯光让暗星看不见
          float air = 0.28 / max(dir.y + 0.03, 0.05) * (1.0 + uHaze * 3.0);
          float seen = uLimit - uHaze * 3.5 - air - mag;
          float show = smoothstep(0.0, 0.7, seen) * step(0.0, dir.y) * smoothstep(0.35, 1.0, uNight);
          float power = pow(10.0, -0.4 * (mag + air));                 // 相对 0 等星的亮度
          vA = show * clamp(0.5 + pow(power, 0.45) * 1.7, 0.0, 1.7);
          if (vA > 0.01) vA *= 1.0 - cloudAt(dir) * 0.96;
          vCol = look.rgb;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(dir * ${DIST}.0, 1.0);
          gl_Position = vA > 0.01 ? vec4(p.xy, p.w, p.w) : vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = uScale * clamp(2.1 + pow(power, 0.42) * 4.4, 2.1, 11.0);
        }`,
        fragmentShader: `varying vec3 vCol; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.15, d); gl_FragColor = vec4(vCol * vA * a, 1.0); }`,
      }),
    );
    stars.frustumCulled = false;
    stars.renderOrder = -0.9;
    group.add(stars);
    last = null; // 行星的位置要重算
  }

  // ---- 月亮：一块正对镜头的圆，按太阳方向打光，月相和倾斜都是对的 ----
  const moonU = {
    ...share,
    uDir: { value: new THREE.Vector3(0, -1, 0) },
    uX: { value: new THREE.Vector3(1, 0, 0) },
    uY: { value: new THREE.Vector3(0, 1, 0) },
    uSunTrue: { value: new THREE.Vector3() },
  };
  const moon = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: moonU,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      side: THREE.DoubleSide,
      vertexShader: `uniform vec3 uDir, uX, uY; varying vec2 vP; void main(){ vP = position.xy * 3.0; vec3 w = uDir * ${DIST}.0 + (uX * vP.x + uY * vP.y) * ${(DIST * MOON_SIZE).toFixed(1)}; vec4 p = projectionMatrix * modelViewMatrix * vec4(w, 1.0); gl_Position = vec4(p.xy, p.w, p.w); }`,
      fragmentShader: `uniform vec3 uDir, uX, uY, uSunTrue; uniform float uHaze, uNight; varying vec2 vP;
      ${CLOUD_GLSL}
      void main(){
        float r = length(vP), aa = fwidth(r);
        if (r > 3.0 || uDir.y < -0.03) discard;
        float cover = cloudAt(uDir), clear = (1.0 - cover * 0.9) * (1.0 - uHaze * 0.55) * smoothstep(-0.03, 0.03, uDir.y);
        vec3 n = uX * vP.x + uY * vP.y - uDir * sqrt(max(0.0, 1.0 - r * r));
        float lit = smoothstep(-0.04, 0.14, dot(n, uSunTrue)), full = 0.5 - 0.5 * dot(uDir, uSunTrue);
        // 月海：几块固定位置的暗斑
        float sea = smoothstep(0.50, 0.66, fbm(vP * 1.35 + vec2(3.1, 8.4))) * 0.50 + (vn(vP * 9.0) - 0.5) * 0.12;
        vec3 face = vec3(1.0, 0.95, 0.84) * (1.0 - sea);
        // 低空的月亮偏橙
        face = mix(face * vec3(1.0, 0.72, 0.42), face, smoothstep(0.02, 0.35, uDir.y));
        float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
        float day = 1.0 - uNight;
        vec3 col = face * (lit * mix(0.80, 0.30, day) + 0.022 * uNight) * disc;
        float glow = exp(-max(0.0, r - 0.9) * 2.6) * (1.0 - smoothstep(2.2, 3.0, r)) * full * uNight * (0.16 + uHaze * 0.25 + cover * 0.18);
        gl_FragColor = vec4((col * clear + vec3(0.75, 0.82, 1.0) * glow), 1.0);
      }`,
    }),
  );
  moon.frustumCulled = false;
  moon.renderOrder = -0.8;
  group.add(moon);

  // ---- 空间站：一个匀速移动的亮点 ----
  const stationGeo = new THREE.BufferGeometry();
  stationGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  stationGeo.setAttribute('bright', new THREE.BufferAttribute(new Float32Array(2), 1));
  const stations = new THREE.Points(
    stationGeo,
    new THREE.ShaderMaterial({
      uniforms: { ...share, uScale: uniforms.uScale },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `attribute float bright; uniform float uScale, uHaze; varying float vA;
      ${CLOUD_GLSL}
      void main(){ vec3 dir = position; vA = bright * (1.0 - cloudAt(dir) * 0.95) * (1.0 - uHaze * 0.7) * step(0.02, dir.y); vec4 p = projectionMatrix * modelViewMatrix * vec4(dir * ${DIST}.0, 1.0); gl_Position = vA > 0.01 ? vec4(p.xy, p.w, p.w) : vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = uScale * 9.0; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.97, 0.88) * vA * (smoothstep(0.5, 0.1, d) * 1.5 + smoothstep(1.0, 0.2, d) * 0.4), 1.0); }`,
    }),
  );
  stations.frustumCulled = false;
  stations.renderOrder = -0.7;
  stations.visible = false;
  group.add(stations);

  const X = new THREE.Vector3(),
    Y = new THREE.Vector3(),
    NORTH = new THREE.Vector3(),
    size = new THREE.Vector2();
  return {
    group,
    setStars,
    /** 最近一次算出的月亮：方向、亮面比例、月相 */
    get moon() {
      return info;
    },
    /** 时间或地点变了才重算 @param {number} ms UTC @param {THREE.Vector3} sunDir 世界坐标 */
    set(ms, lat, lon, sunDir) {
      if (last && Math.abs(ms - last.ms) < 4000 && last.lat === lat && last.lon === lon) return info;
      last = { ms, lat, lon };
      const m = skyMatrix(ms, lat, lon);
      uniforms.uSky.value.set(...m[0], ...m[1], ...m[2]);
      info = moonAt(ms, lat, lon);
      const d = moonU.uDir.value.fromArray(info.dir);
      NORTH.set(m[0][2], m[1][2], m[2][2]); // 天北极：月面的“上”朝它
      Y.copy(NORTH).addScaledVector(d, -NORTH.dot(d)).normalize();
      X.crossVectors(d, Y).normalize();
      moonU.uX.value.copy(X);
      moonU.uY.value.copy(Y);
      moonU.uSunTrue.value.copy(sunDir);
      if (stars) {
        const p = stars.geometry.attributes.position,
          l = stars.geometry.attributes.look;
        planetsAt(ms).forEach((q, i) => {
          p.setXYZ(i, ...q.v);
          l.setXYZW(i, ...starColour(q.bv), q.mag);
        });
        p.needsUpdate = l.needsUpdate = true;
      }
      uniforms.uLimit.value = 5.9 - (info.dir[1] > 0 ? info.lit * 0.7 : 0); // 满月的晚上星星少
      return info;
    },
    /** @param {Array<{dir:number[], bright:number}>} list 最多两个 */
    setStations(list) {
      stations.visible = list.length > 0;
      const p = stationGeo.attributes.position,
        b = stationGeo.attributes.bright;
      for (let i = 0; i < 2; i++) {
        p.setXYZ(i, ...(list[i]?.dir ?? [0, -1, 0]));
        b.setX(i, list[i]?.bright ?? 0);
      }
      p.needsUpdate = b.needsUpdate = true;
    },
    update(center, renderer) {
      group.position.copy(center);
      uniforms.uScale.value = renderer.getDrawingBufferSize(size).y / 900;
      if (stars) stars.visible = skyUniforms.uNight.value > 0.3;
    },
    dispose() {
      for (const o of [stars, moon, stations])
        if (o) {
          o.geometry.dispose();
          o.material.dispose();
        }
      group.removeFromParent();
    },
  };
}
