// 可选后处理：轻微泛光 + ACES 色调映射。关闭时直接渲染（色调映射由渲染器完成）。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// 细腻画风的调色：提饱和、轻微反差、暗部偏蓝
const LOOK = `vec3 gradeLook(vec3 c, float day){
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(vec3(l), c, 1.16);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.34 * day);
  return c + vec3(-0.004, 0.004, 0.022) * (1.0 - smoothstep(0.0, 0.45, l)) * day;
}`;
/** 开着泛光时最后走一遍：调色 + 四角压暗一点 */
const gradeMaterial = () =>
  new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: { tDiffuse: { value: null }, uNight: { value: 0 } },
    vertexShader:
      'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uNight; varying vec2 vUv;
    ${LOOK}
    void main(){
      vec3 c = gradeLook(texture2D(tDiffuse, vUv).rgb, 1.0 - uNight);
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * 0.22;
      gl_FragColor = vec4(c, 1.0);
    }`,
  });
/** 没开泛光（手机默认）时直接画到屏幕，把调色并进色调映射里，不用多走一遍 */
function gradedToneMapping() {
  const key = 'tonemapping_pars_fragment',
    plain = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  THREE.ShaderChunk[key] = THREE.ShaderChunk[key].replace(
    plain,
    `${LOOK}
vec3 CustomToneMapping( vec3 color ) { return pow(clamp(gradeLook(pow(ACESFilmicToneMapping(color), vec3(1.0 / 2.2)), 1.0), 0.0, 1.0), vec3(2.2)); }`,
  );
  return THREE.CustomToneMapping;
}

/** samples：多重采样抗锯齿的倍数；grade：细腻画风的调色 */
export function createPostFX(renderer, scene, camera, { samples = 4, grade = false } = {}) {
  const direct = grade ? gradedToneMapping() : THREE.ACESFilmicToneMapping;
  const size = new THREE.Vector2();
  // 第一次用到泛光时才建缓冲区：手机默认不开，省下几十 MB 显存
  let composer = null,
    bloom = null,
    grading = null;
  const create = () => {
    renderer.getSize(size);
    // EffectComposer 自带的画布没有抗锯齿，这里换成多重采样的
    const pr = renderer.getPixelRatio();
    composer = new EffectComposer(
      renderer,
      new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, {
        type: THREE.HalfFloatType,
        samples,
        stencilBuffer: true,
      }),
    );
    composer.setPixelRatio(pr);
    composer.setSize(size.x, size.y);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.25, 0.4, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    if (grade) composer.addPass((grading = new ShaderPass(gradeMaterial())));
  };
  // 模板和深度只在画场景的那一遍里用，画完只要颜色。Three.js 默认把三样都从多重采样缓冲里解析出来，
  // 而 Windows 的浏览器（D3D11）不能让显卡解析模板，要搬回 CPU 算，每帧都会卡住显卡。
  // 0.160 还没有公开的开关，这里用它内部的标记；升级到有 resolveDepthBuffer / resolveStencilBuffer 的版本后，改成在画布上设 false。
  // 改窗口大小时标记会跟着缓冲区一起清掉，所以每帧都设。
  const resolveColorOnly = () => {
    for (const target of [composer.renderTarget1, composer.renderTarget2])
      renderer.properties.get(target).__ignoreDepthValues = true;
  };
  let enabled = true;
  return {
    get enabled() {
      return enabled;
    },
    setEnabled(v) {
      enabled = v;
    },
    setPixelRatio(r) {
      composer?.setPixelRatio(r);
    },
    setSize(w, h) {
      composer?.setSize(w, h);
      bloom?.resolution.set(w / 2, h / 2);
    },
    /** night: 0-1，夜里泛光更明显 */
    render(night = 0) {
      renderer.toneMapping = enabled ? THREE.ACESFilmicToneMapping : direct;
      if (!enabled) {
        renderer.render(scene, camera);
        return;
      }
      if (!composer) create();
      bloom.strength = 0.18 + night * 0.7;
      bloom.threshold = 0.92 - night * 0.35;
      if (grading) grading.uniforms.uNight.value = night;
      resolveColorOnly();
      composer.render();
    },
    dispose() {
      grading?.dispose();
      composer?.dispose();
    },
  };
}
