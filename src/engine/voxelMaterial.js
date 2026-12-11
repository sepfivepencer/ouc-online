// 体素材质：在 MeshStandardMaterial 上打补丁，保留 Three.js 的阴影、雾和色调映射。
// - 纹理坐标由物体空间坐标和法线算出（greedy 合并后的大面也能逐格平铺）
// - tile 属性选择图集里的格子；顶点色 = 调色板颜色 × 环境光遮蔽
// - glow 属性 × uNight 控制夜间发光（窗户、路灯）
// - 远处把纹理细节淡出到平均亮度，减少闪烁
import * as THREE from 'three';
import { TILE, TEX_MEAN } from './atlas.js';

export function createVoxelMaterial(atlas, shared, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.9,
    metalness: 0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    depthWrite: !opts.transparent
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlas = { value: atlas };
    shader.uniforms.uAtlasGrid = { value: new THREE.Vector2(atlas.userData.cols, atlas.userData.rows) };
    shader.uniforms.uNight = shared.uNight;
    shader.uniforms.uGlowColor = shared.uGlowColor;
    shader.uniforms.uDetailFar = shared.uDetailFar;
    shader.uniforms.uLodScale = { value: 1 };
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float tile;
attribute float glow;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying float vTile;
varying float vGlow;
varying float vViewDist;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vVoxPos = position;
vVoxNormal = normal;
vTile = tile;
vGlow = glow;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vViewDist = -mvPosition.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uAtlas;
uniform vec2 uAtlasGrid;
uniform float uNight;
uniform vec3 uGlowColor;
uniform float uDetailFar;
varying vec3 vVoxPos;
varying vec3 vVoxNormal;
varying float vTile;
varying float vGlow;
varying float vViewDist;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 n = abs(vVoxNormal);
  vec2 uv = n.y > 0.5 ? vVoxPos.xz : (n.x > 0.5 ? vec2(vVoxPos.z, -vVoxPos.y) : vec2(vVoxPos.x, -vVoxPos.y));
  vec2 f = clamp(fract(uv), 0.5 / ${TILE}.0, 1.0 - 0.5 / ${TILE}.0);
  vec2 cell = vec2(mod(vTile, uAtlasGrid.x), floor(vTile / uAtlasGrid.x));
  float lum = texture2D(uAtlas, (cell + f) / uAtlasGrid).r * 1.15;
  lum = mix(lum, ${TEX_MEAN.toFixed(2)}, smoothstep(uDetailFar * 0.4, uDetailFar, vViewDist));
  diffuseColor.rgb *= lum / ${TEX_MEAN.toFixed(2)};
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += uGlowColor * vGlow * uNight * 1.3;`);
  };
  mat.customProgramCacheKey = () => `voxel-${opts.transparent ? 't' : 'o'}`;
  return mat;
}
