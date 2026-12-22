// 树的材质：叶片贴图 + 上亮下暗的手绘渐变 + 四季（变色、落叶、开花、积雪）+ 随风摆动。
import * as THREE from 'three';

let leafTex = null;
/** 叶簇贴图：一簇圆头叶片。R = 明暗，A = 形状；正中间一块是实心的，给球团内核用 */
function leafTexture() {
  if (leafTex) return leafTex;
  const N = 128,
    px = new Uint8Array(N * N * 4);
  const leaves = [];
  let a = 77;
  const r = () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
  for (let i = 0; i < 26; i++) {
    const t = i * 2.39996,
      d = Math.sqrt((i + 0.3) / 26) * 0.37;
    leaves.push({
      x: 0.5 + Math.cos(t) * d,
      y: 0.5 + Math.sin(t) * d,
      rot: t + (r() - 0.5) * 1.2,
      l: 0.12 + r() * 0.035,
      w: 0.062 + r() * 0.02,
      v: 0.72 + r() * 0.28,
    });
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let v = 0.62,
        cover = 0;
      const u = (x + 0.5) / N,
        w = (y + 0.5) / N;
      for (const f of leaves) {
        const dx = u - f.x,
          dy = w - f.y,
          c = Math.cos(f.rot),
          s = Math.sin(f.rot);
        const p = (dx * c + dy * s) / f.l,
          q = (-dx * s + dy * c) / f.w;
        const k = Math.abs(p) < 1 ? 1 - Math.abs(q) / Math.max(0.02, Math.sqrt(1 - p * p) * (1 - 0.35 * p)) : -1;
        const e = Math.max(0, Math.min(1, k * 4 + 0.5));
        if (e > 0) {
          v = v * (1 - e) + f.v * (0.86 + 0.14 * Math.min(1, Math.abs(q) * 4)) * e;
          cover = Math.max(cover, e);
        }
      }
      const i = (y * N + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = Math.round(v * 255);
      px[i + 3] = Math.round(cover * 255);
    }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (leafTex = t);
}

/** 顶点变形：树干按高度、树冠按半径缩放，再加风。主材质和阴影共用 */
const deform = (nearRadius) => `vec3 transformed;
if (part.x > 1.5 && part.x < 2.5) transformed = vec3(position.x * (0.7 + tree.y * 0.17), position.y * (tree.x + 0.9), position.z * (0.7 + tree.y * 0.17));
else {
  bool cone = tree.z > 2.5;
  float R = tree.y * 1.22;
  transformed = position * (cone ? vec3(R, 2.3 + tree.x * 0.35, R) : vec3(R, R * 0.94, R)) + vec3(0.0, cone ? tree.x + 2.4 : tree.x + 0.9 + R * 0.62, 0.0);
}
vec3 tp = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
float ws = length(uWind);
float ph = uTime * (1.1 + ws * 0.10) + tp.x * 0.31 + tp.z * 0.23;
float hgt = clamp(transformed.y / 9.0, 0.0, 1.2);
transformed.xz += (vec2(sin(ph), cos(ph * 0.83)) * (0.04 + ws * 0.012)) * hgt * hgt;
#ifndef TREE_FAR
if (part.x < 0.5) transformed += sin(uTime * (2.4 + ws * 0.15) + dot(position, vec3(7.0, 5.0, 9.0)) + tp.x) * vec3(0.03, 0.02, 0.03) * (0.5 + ws * 0.12);
#else
if (distance(tp.xz, uTreeFocus) < ${nearRadius.toFixed(1)}) transformed = vec3(0.0, -500.0, 0.0);
#endif`;

/** 近处树的阴影：叶片不挖洞，影子是柔和的一团；冬天落叶后只剩枝干的影子 */
export function createTreeDepthMaterial(shared, nearRadius) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uWind', 'uTreeFocus', 'uLeafGone']) sh.uniforms[k] = shared[k];
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 part; attribute vec4 tree; uniform float uTime; uniform vec2 uWind, uTreeFocus; uniform vec3 uLeafGone;`,
      )
      .replace(
        '#include <begin_vertex>',
        `${deform(nearRadius)}
if (part.x < 0.5 || (part.x < 1.5 && tree.z < 2.5 && (tree.z > 0.5 && tree.z < 1.5 ? uLeafGone.y : uLeafGone.x) > 0.5)) transformed = vec3(0.0);`,
      );
  };
  return mat;
}

export function createFoliageMaterial(shared, nearRadius, { far = false } = {}) {
  const mat = new THREE.MeshLambertMaterial({ side: far ? THREE.FrontSide : THREE.DoubleSide, alphaToCoverage: !far });
  mat.onBeforeCompile = (sh) => {
    for (const k of [
      'uTime',
      'uWind',
      'uSnow',
      'uLeafGone',
      'uLeafTurn',
      'uBlossom',
      'uTreeFocus',
      'uSkyTop',
      'uSunColor',
      'uSunDirW',
    ])
      sh.uniforms[k] = shared[k];
    sh.uniforms.uLeaf = { value: leafTexture() };
    const defs = far ? '#define TREE_FAR\n' : '';
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${defs}attribute vec2 part; attribute vec4 tree;
uniform float uTime; uniform vec2 uWind, uTreeFocus;
varying vec2 vLeafUv; varying vec2 vPart; varying vec2 vKind; varying vec3 vWN; varying vec3 vWP;`,
      )
      .replace(
        '#include <begin_vertex>',
        `${deform(nearRadius)}
vLeafUv = uv; vPart = part; vKind = tree.zw;
vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${defs}uniform sampler2D uLeaf;
uniform vec3 uLeafGone, uLeafTurn, uSkyTop, uSunColor, uSunDirW; uniform float uBlossom, uSnow;
varying vec2 vLeafUv; varying vec2 vPart; varying vec2 vKind; varying vec3 vWN; varying vec3 vWP;
float th(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float th3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(th(i), th(i+vec3(1,0,0)), f.x), mix(th(i+vec3(0,1,0)), th(i+vec3(1,1,0)), f.x), f.y), mix(mix(th(i+vec3(0,0,1)), th(i+vec3(1,0,1)), f.x), mix(th(i+vec3(0,1,1)), th(i+vec3(1,1,1)), f.x), f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `
float bark = step(1.5, vPart.x);
float shade = vPart.y;
{
  float kind = vKind.x, rnd = vKind.y;
  float gone = kind < 0.5 ? uLeafGone.x : kind < 1.5 ? uLeafGone.y : kind < 2.5 ? uLeafGone.x : 0.0;
  float turn = kind < 0.5 ? uLeafTurn.x : kind < 1.5 ? uLeafTurn.y : kind < 2.5 ? uLeafTurn.x : 0.0;
  gone = smoothstep(rnd * 0.35, rnd * 0.35 + 0.65, gone);
  turn = smoothstep(rnd * 0.4, rnd * 0.4 + 0.6, turn);
  vec3 dark = kind > 2.5 ? vec3(0.018, 0.10, 0.065) : kind > 0.5 && kind < 1.5 ? vec3(0.07, 0.17, 0.02) : mix(vec3(0.028, 0.13, 0.022), vec3(0.05, 0.16, 0.018), rnd);
  vec3 light = kind > 2.5 ? vec3(0.10, 0.34, 0.17) : kind > 0.5 && kind < 1.5 ? vec3(0.36, 0.52, 0.07) : mix(vec3(0.17, 0.46, 0.07), vec3(0.33, 0.54, 0.09), rnd);
  vec3 aD = kind > 0.5 && kind < 1.5 ? vec3(0.45, 0.21, 0.01) : mix(vec3(0.27, 0.06, 0.015), vec3(0.30, 0.13, 0.015), rnd);
  vec3 aL = kind > 0.5 && kind < 1.5 ? vec3(0.95, 0.66, 0.06) : mix(vec3(0.85, 0.27, 0.05), vec3(0.88, 0.50, 0.08), rnd);
  dark = mix(dark, aD, turn); light = mix(light, aL, turn);
  if (kind > 1.5 && kind < 2.5) { dark = mix(dark, vec3(0.55, 0.20, 0.30), uBlossom); light = mix(light, vec3(1.0, 0.66, 0.76), uBlossom); }
  vec4 t = vec4(1.0);
#ifndef TREE_FAR
  if (vPart.x < 0.5) t = texture2D(uLeaf, vLeafUv);
#endif
#ifdef TREE_FAR
  { // 没有叶片贴图，用噪点撑出叶簇的疏密
    vec3 q = vWP * 1.5; float k = th3(q) * 0.65 + th3(q * 2.3) * 0.35;
    t.r = 0.36 + k * 0.62;
  }
#endif
  vec3 leaf = mix(dark, light, clamp(shade * 0.85 + (t.r - 0.75) * 0.9, 0.0, 1.0));
  float up = smoothstep(0.15, 0.75, vWN.y);
  leaf = mix(leaf, vec3(0.86, 0.90, 0.96), up * uSnow * 0.92);
  vec3 woodc = mix(vec3(0.13, 0.075, 0.045), vec3(0.30, 0.19, 0.115), smoothstep(0.0, 0.8, vPart.y) * 0.6 + 0.4 * step(0.5, fract(vLeafUv.x * 5.0 + sin(vWP.y * 3.0) * 0.25)));
  diffuseColor.rgb = mix(leaf, woodc, bark);
  if (bark < 0.5) {
    float g = gone * 1.02;
#ifdef TREE_FAR
    if (th(floor(vWP * 2.2)) < g * 0.86) discard;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.12, 0.085), gone * 0.9);
#else
    if (vPart.x > 0.5) { if (gone > 0.35) discard; }                    // 落叶后内核先消失
    else if (th(floor(vWP * 1.6)) < g * 1.01) discard;
    // 侧对着镜头的叶片淡出，不会变成一条黑线
    float face = abs(dot(normalize(cross(dFdx(vWP), dFdy(vWP))), normalize(cameraPosition - vWP)));
    t.a *= smoothstep(0.10, 0.34, face);
    float a = (t.a - 0.42) / max(fwidth(t.a), 1e-3) + 0.5;
    if (vPart.x < 0.5) { if (a < 0.02) discard; diffuseColor.a = clamp(a, 0.0, 1.0); }
#endif
  }
}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
normal = normalize((viewMatrix * vec4(vWN, 0.0)).xyz);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
{ // 逆光透光和天空色的边缘光
  vec3 V = normalize(cameraPosition - vWP);
  float rim = pow(1.0 - clamp(dot(vWN, V), 0.0, 1.0), 3.0);
  float back = pow(clamp(dot(-V, uSunDirW), 0.0, 1.0), 3.0) * 0.5 + 0.12;
  outgoingLight += (1.0 - bark) * diffuseColor.rgb * uSunColor * (back * shade + rim * 0.25 * max(vWN.y, 0.0));
}
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `tree-${far ? 'far' : 'near'}`;
  return mat;
}
