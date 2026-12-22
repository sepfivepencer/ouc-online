// 体素材质：在 MeshStandardMaterial 上打补丁，保留 Three.js 的阴影、雾和色调映射。
// - 纹理坐标由物体空间坐标和法线算出（greedy 合并后的大面也能逐格平铺）
// - tile 属性选择图集里的格子；顶点色 = 调色板颜色 × 环境光遮蔽
// - glow 属性 × uNight 控制夜间发光（窗户、路灯）
// - 远处把纹理细节淡出到平均亮度，减少闪烁
// - 四季：树叶按树种变色、落叶、开花，草地枯黄；天气：积雪、湿地面、积水；水面波纹
// 室内家具用 indoor: true：不积雪、不淋湿，灯具一直亮。
// 手机用 simple: true：换成 MeshLambertMaterial，没有高光，每个像素算得少很多。
import * as THREE from 'three';
import { TILE, TEX_MEAN } from './atlas.js';
import { TILE_ID } from './tiles.js';

const is = (name) => `(abs(vTile - ${TILE_ID[name]}.0) < 0.5)`;

export function createVoxelMaterial(atlas, shared, opts = {}) {
  const mat = new (opts.simple ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial)({
    vertexColors: true,
    ...(opts.simple ? {} : { roughness: opts.roughness ?? 0.9, metalness: 0 }),
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    depthWrite: !opts.transparent,
    side: opts.side ?? THREE.FrontSide,
  });
  const defines = `${opts.indoor ? '#define VOX_INDOOR\n' : ''}${opts.sway ? '#define VOX_SWAY\n' : ''}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlas = { value: atlas };
    shader.uniforms.uAtlasGrid = { value: new THREE.Vector2(atlas.userData.cols, atlas.userData.rows) };
    for (const k of [
      'uNight',
      'uGlowColor',
      'uDetailFar',
      'uTime',
      'uSnow',
      'uWet',
      'uWind',
      'uSkyHor',
      'uLeafGone',
      'uLeafTurn',
      'uBlossom',
      'uDry',
    ])
      shader.uniforms[k] = shared[k];
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
attribute float tile;
attribute float glow;
uniform float uTime;
uniform vec2 uWind;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vTile;
varying float vGlow;
varying float vViewDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vVoxPos = position;
vVoxNormal = normal;
vTile = tile;
vGlow = glow;
{
  mat4 wm = modelMatrix;
  #ifdef USE_INSTANCING
    wm = wm * instanceMatrix;
  #endif
  vWorldPos = (wm * vec4(position, 1.0)).xyz;
  vWorldNormal = normalize(mat3(wm) * normal);
  #ifdef VOX_SWAY
    float sw = sin(uTime * (1.4 + length(uWind) * 0.12) + vWorldPos.x * 0.7 + vWorldPos.z * 0.5) * (0.05 + length(uWind) * 0.012) * position.y;
    transformed.x += sw; transformed.z += sw * 0.6;
  #endif
}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vViewDist = -mvPosition.z;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
uniform sampler2D uAtlas;
uniform vec2 uAtlasGrid;
uniform float uNight, uDetailFar, uTime, uSnow, uWet, uBlossom, uDry;
uniform vec3 uGlowColor, uSkyHor, uLeafGone, uLeafTurn;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vTile;
varying float vGlow;
varying float vViewDist;
float vxPuddle = 0.0;
float vxWater = 0.0;
float vxWave = 0.0;
float vxH2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vxH3(vec3 p){ return vxH2(p.xz + p.y * 17.13); }
float vxN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(vxH2(i), vxH2(i+vec2(1,0)), f.x), mix(vxH2(i+vec2(0,1)), vxH2(i+vec2(1,1)), f.x), f.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 n = abs(vVoxNormal);
  vec2 uv = n.y > 0.5 ? vVoxPos.xz : (n.x > 0.5 ? vec2(vVoxPos.z, -vVoxPos.y) : vec2(vVoxPos.x, -vVoxPos.y));
  vec2 f = clamp(fract(uv), 0.5 / ${TILE}.0, 1.0 - 0.5 / ${TILE}.0);
  vec2 cell = vec2(mod(vTile, uAtlasGrid.x), floor(vTile / uAtlasGrid.x));
  float lum = texture2D(uAtlas, (cell + f) / uAtlasGrid).r * 1.15;
  float far = smoothstep(uDetailFar * 0.4, uDetailFar, vViewDist);
  lum = mix(lum, ${TEX_MEAN.toFixed(2)}, far);
  diffuseColor.rgb *= lum / ${TEX_MEAN.toFixed(2)};
#ifndef VOX_INDOOR
  float bright = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  bool ginkgo = ${is('leaves_ginkgo')};
  bool blossom = ${is('leaves_blossom')};
  bool plain = ${is('leaves')};
  bool evergreen = ${is('leaves_evergreen')};
  bool leaf = ginkgo || blossom || plain;
  bool grass = ${is('grass_top')} || ${is('grass_side')};
  // 往面的背后退一点再取整，避免正好落在格线上
  vec3 inside = vWorldPos - vWorldNormal * 0.02;
  if (evergreen) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(bright) * vec3(0.75, 1.0, 0.85), 0.35) * 2.3;
  if (leaf) {
    // 每 7 米左右一个随机值：相邻的树颜色、落叶进度都略有不同
    float tree = vxN(inside.xz * 0.16);
    float gone = ginkgo ? uLeafGone.y : uLeafGone.x;
    float turn = ginkgo ? uLeafTurn.y : uLeafTurn.x;
    gone = smoothstep(tree * 0.35, tree * 0.35 + 0.65, gone);
    turn = smoothstep(tree * 0.4, tree * 0.4 + 0.6, turn);
    vec3 autumn = ginkgo ? vec3(0.86, 0.52, 0.035) : blossom ? vec3(0.50, 0.095, 0.035) : mix(vec3(0.50, 0.20, 0.03), vec3(0.42, 0.29, 0.05), step(0.5, tree));
    diffuseColor.rgb = mix(diffuseColor.rgb, autumn * (0.35 + bright * 4.2), turn * 0.92);
    if (blossom) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.50, 0.60) * (0.45 + bright * 1.6), uBlossom);
    // 掉叶：近处挖成稀疏的枝条，远处只变成灰褐色
    float twig = vxH3(floor(inside * 7.0) + 0.5);
    float open = gone * 0.74;
    if (far < 0.5 && twig < open) discard;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.083, 0.06) * (0.7 + twig * 0.7), gone * 0.95);
  }
  if (grass) {
    // 草地大块深浅变化 + 冬天枯黄
    float patchy = vxN(vWorldPos.xz * 0.045) * 0.65 + vxN(vWorldPos.xz * 0.31) * 0.35;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(bright) * vec3(1.12, 1.0, 0.62), 0.16 + patchy * 0.30);
    diffuseColor.rgb *= 0.74 + patchy * 0.42;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.27, 0.12) * (0.45 + bright * 2.4), uDry * (0.62 + patchy * 0.3));
  }
  float up = smoothstep(0.5, 0.9, vWorldNormal.y);
  bool sheltered = ${is('wood_top')} || ${is('planks')} || ${is('floor_tile')} || ${is('water')} || ${is('glass')} || ${is('glass_clear')};
  bool sandy = ${is('sand')};
  bool hard = ${is('asphalt')} || ${is('paving')};
  if (!sheltered) {
    float sn = vxN(vWorldPos.xz * 0.22) * 0.55 + vxN(vWorldPos.xz * 1.3) * 0.25 + vxH3(floor(vWorldPos * 8.0)) * 0.2 * (1.0 - far);
    float amount = uSnow * (hard ? 0.62 : sandy ? 0.5 : 1.0) * (leaf || evergreen ? 0.9 : 1.0);
    float white = smoothstep(1.0 - amount * 1.05, 1.18 - amount * 1.05, sn) * up * step(0.01, uSnow);
    if (leaf || evergreen) white = max(white, uSnow * 0.35 * step(0.55, sn));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.92) * (0.93 + 0.07 * lum), white);
    // 雨天：颜色变深，路面有积水
    float wet = uWet * (1.0 - white);
    diffuseColor.rgb *= 1.0 - wet * (hard ? 0.42 : 0.22) * mix(0.5, 1.0, up);
    if (hard) {
      vec2 pp = mix(floor(vWorldPos.xz * 8.0) / 8.0, vWorldPos.xz, far);
      vxPuddle = smoothstep(0.62, 0.66, vxN(pp * 0.42) * 0.7 + vxN(pp * 1.7) * 0.3) * wet * up;
    }
  }
  if (${is('water')} && vWorldNormal.y > 0.5) {
    vxWater = 1.0;
    vec2 wp = floor(vWorldPos.xz * 4.0) / 4.0;
    vxWave = vxN(wp * 0.9 + uTime * vec2(0.35, 0.22)) * 0.6 + vxN(wp * 2.3 - uTime * vec2(0.3, 0.45)) * 0.4;
    diffuseColor.rgb *= 0.72 + vxWave * 0.5;
    diffuseColor.a = 0.9;
  }
#endif
  if (${is('glass_clear')}) diffuseColor.a = 0.16;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.32, max(vxPuddle, vxWater * 0.8));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef VOX_INDOOR
totalEmissiveRadiance += diffuseColor.rgb * vGlow * 1.3; // 灯和指示牌用自己的颜色发光
#else
totalEmissiveRadiance += uGlowColor * vGlow * uNight * 1.3;
{
  // 积水和水面映出天空（越平视越亮）
  float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normalize(vNormal)), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += uSkyHor * (vxPuddle * (0.05 + fres * 0.55) + vxWater * (0.03 + fres * 0.45 + step(0.74, vxWave) * 0.10));
}
#endif`,
      );
  };
  mat.customProgramCacheKey = () =>
    `voxel-${opts.transparent ? 't' : 'o'}${opts.indoor ? 'i' : ''}${opts.sway ? 's' : ''}`;
  return mat;
}
