// 细腻画风的主材质：在 MeshStandardMaterial 上打补丁，保留阴影、雾和色调映射。
// - 所有图案（砖、瓦、石材、铺装、窗户）都是按米画的函数，带抗锯齿，近看不糊、远看不闪
// - 外凸的棱在着色时磨圆，受光时有一道亮边；内凹的角和墙脚有柔和暗部
// - 外墙窗户按视线算出窗洞的侧壁，有真实的深度感；玻璃映天空，夜里亮灯
// - 天气和季节和方块画风共用一套参数
// sheltered: true 不积雪、不淋湿（进楼后的室内）
// 手机用 simple: true：换成 MeshLambertMaterial，没有高光，每个像素算得少很多。
import * as THREE from 'three';
import { TILE_ID } from '../engine/tiles.js';
import { FACADE, STYLE_LIST } from './facade.js';
import { EDGE_SCALE, FAC_SCALE } from './builder.js';

const f1 = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const is = (...names) => `(${names.map((n) => `abs(vTile - ${TILE_ID[n]}.0) < 0.5`).join(' || ')})`;
const pick = (key) => STYLE_LIST.map((s) => `st < ${s.id}.5 ? ${f1(s[key])}`).join(' : ') + ' : 0.0';

export function createSmoothMaterial(shared, opts = {}) {
  const mat = new (opts.simple ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial)({
    vertexColors: true,
    ...(opts.simple ? {} : { roughness: opts.roughness ?? 0.82, metalness: 0 }),
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    depthWrite: !opts.transparent,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.offset)
    Object.assign(mat, {
      polygonOffset: true,
      polygonOffsetFactor: opts.offset * 0.12,
      polygonOffsetUnits: opts.offset * 2,
    });
  // 地面各层和室内地板几乎在同一平面，贴着镜头时光靠深度分不清上下。
  // 上层先画，在模板缓冲里记下层号；下层的号小，就不会再盖上去。
  const rank = opts.sheltered ? 255 : opts.offset ? 255 - opts.offset : 0;
  if (rank)
    Object.assign(mat, {
      stencilWrite: true,
      stencilRef: rank,
      stencilFunc: THREE.GreaterEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    });
  const defines = ['indoor', 'sway', 'transparent', 'sheltered']
    .filter((k) => opts[k])
    .map((k) => `#define SM_${k.toUpperCase()}`)
    .join('\n');
  mat.onBeforeCompile = (shader) => {
    for (const k of [
      'uNight',
      'uGlowColor',
      'uTime',
      'uSnow',
      'uWet',
      'uWind',
      'uSkyHor',
      'uSkyTop',
      'uDry',
      'uHide',
      'uSunDirW',
      'uSunColor',
    ])
      shader.uniforms[k] = shared[k];
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
attribute float tile, glow, bid;
attribute vec2 uvm;
attribute vec4 bev, occ, fac;
uniform float uTime, uHide;
uniform vec2 uWind;
varying vec3 vP, vW, vN;
varying vec2 vUvm;
varying vec4 vBev, vOcc;
flat varying vec4 vFac;
flat varying vec2 vTG;
#define vTile vTG.x
#define vGlow vTG.y`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vP = position; vUvm = uvm; vBev = bev * ${EDGE_SCALE}; vOcc = occ * ${EDGE_SCALE}; vFac = fac * vec4(${FAC_SCALE}, ${FAC_SCALE}, 1.0, 1.0); vTG = vec2(tile, glow);
{
  mat4 wm = modelMatrix;
  #ifdef USE_INSTANCING
    wm = wm * instanceMatrix;
  #endif
  vW = (wm * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(wm) * normal);
  #ifdef SM_SWAY
    float sw = sin(uTime * (1.4 + length(uWind) * 0.12) + vW.x * 0.7 + vW.z * 0.5) * (0.05 + length(uWind) * 0.012) * position.y;
    transformed.x += sw; transformed.z += sw * 0.6;
  #endif
  if (bid > 0.5 && abs(bid - uHide) < 0.5) transformed = vec3(0.0, -900.0, 0.0);
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
uniform float uNight, uTime, uSnow, uWet, uDry;
uniform vec3 uGlowColor, uSkyHor, uSkyTop, uSunDirW, uSunColor;
varying vec3 vP, vW, vN;
varying vec2 vUvm;
varying vec4 vBev, vOcc;
flat varying vec4 vFac;
flat varying vec2 vTG;
#define vTile vTG.x
#define vGlow vTG.y
vec3 smBend = vec3(0.0);     // 世界空间里的法线偏移
vec3 smEmit = vec3(0.0);
float smRough = -1.0;
float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
float fbm2(vec2 p){ return ns(p) * 0.62 + ns(p * 2.7 + 5.3) * 0.38; }
// 长度可能是 0 的向量（只盖住半个像素的小三角形求导会得到 0），直接 normalize 会算出 NaN，再被泛光抹成一大块黑
vec3 unit(vec3 v){ return v / max(length(v), 1e-6); }
// 抗锯齿的缝：x 每隔 p 米一条宽 w 的线；太远时淡化成平均值
float seam(float x, float p, float w, float fw){ float d = abs(fract(x / p + 0.5) - 0.5) * p; float s = 1.0 - smoothstep(w * 0.5 - fw * 0.5, w * 0.5 + fw, d); return mix(s, w / p, smoothstep(0.18, 0.5, fw / p)); }
float inR(vec2 p, vec2 c, vec2 h, float fw){ vec2 d = abs(p - c) - h; return 1.0 - smoothstep(-fw, fw, max(d.x, d.y)); }
vec3 smBrick(vec3 c, vec2 p, float fw, float keep){
  float row = floor(p.y / 0.32), x = p.x + mod(row, 2.0) * 0.42;
  float id = h2(vec2(floor(x / 0.84), row));
  float fade = 1.0 - smoothstep(0.10, 0.34, fw);
  float j = max(seam(p.y, 0.32, 0.035, fw), seam(x, 0.84, 0.035, fw));
  float show = mix(0.35, 1.0, smoothstep(0.35, 0.65, fbm2(p * 0.22 + 7.0))) * keep;
  c *= 1.0 + ((id - 0.5) * 0.30 + (fract(p.y / 0.32) - 0.5) * 0.10) * fade * show;
  return mix(c, c * 0.62 + 0.10, j * fade * show * 0.55);
}
vec3 smStone(vec3 c, vec2 p, float fw){
  float row = floor(p.y / 0.7), x = p.x + mod(row, 2.0) * 0.7;
  float id = h2(vec2(floor(x / 1.4), row) + 3.0), fade = 1.0 - smoothstep(0.2, 0.7, fw);
  float j = max(seam(p.y, 0.7, 0.04, fw), seam(x, 1.4, 0.04, fw));
  c *= 1.0 + (id - 0.5) * 0.12 * fade;
  return mix(c, c * 0.72, j * fade * 0.6);
}
vec3 smPlaster(vec3 c, vec2 p){ return c * (0.955 + fbm2(p * 0.35) * 0.09); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 wn = normalize(vN);
  vec3 c = diffuseColor.rgb;
  float dist = length(vW - cameraPosition);
  vec2 fuv = fwidth(vUvm);
  float side = 1.0 - smoothstep(0.4, 0.75, abs(wn.y));
  vec2 p = vUvm;
  // 三个面都能用的材质坐标（没有 uvm 的小物件）
  float fw = max(fuv.x, fuv.y);
  vec3 T = normalize(abs(wn.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : cross(vec3(0.0, 1.0, 0.0), wn)), B = cross(wn, T);
  float ndv = clamp(dot(normalize(cameraPosition - vW), wn), 0.0, 1.0);
  // 由屏幕导数求“某个量在世界里往哪个方向增大”
  vec3 dpx = dFdx(vW), dpy = dFdy(vW), r1 = cross(dpy, wn), r2 = cross(wn, dpx);
  float det = dot(dpx, r1);
  vec4 bx = dFdx(vBev), by = dFdy(vBev);
  vec2 ux = dFdx(vUvm), uy = dFdy(vUvm);
  vec3 sky0 = mix(uSkyHor * 0.55 + 0.02, mix(uSkyTop, vec3(dot(uSkyTop, vec3(0.3, 0.59, 0.11))) * vec3(0.92, 1.02, 1.08), 0.35), smoothstep(-0.35, 0.25, normalize(vW - cameraPosition).y));

  if (vTile > ${FACADE}.0 - 0.5) {
    float code = vTile - ${FACADE}.0, st = floor(code / 4.0 + 0.01), pat = code - st * 4.0;
    float bay = vFac.x, sto = vFac.y, n = vFac.w;
    vec2 cell = floor(vUvm), m = (vUvm - cell) * vec2(bay, sto);
    vec2 pm = vec2(vUvm.x * bay, vUvm.y * sto);
    float fx = fuv.x * bay, fy = fuv.y * sto, fm = max(fx, fy) * 0.75;
    c = pat < 0.5 ? smPlaster(c, pm) : pat < 1.5 ? smBrick(c, pm, fm, 1.0) : smStone(c, pm, fm);
    vec3 trim = pat < 0.5 ? mix(c, vec3(0.93, 0.91, 0.86), 0.72) : vec3(0.86, 0.82, 0.74);
    float ww = (${pick('w')}) * bay, wh = (${pick('h')}) * sto, wy = (${pick('y')}) * sto, mull = ${pick('mull')}, belt = ${pick('belt')};
    // 每层腰线：一条浅色凸带，下面有影子
    if (belt > 0.5 && vUvm.y > 0.5) {
      float v = m.y;
      float on = smoothstep(-fy, fy, v) * (1.0 - smoothstep(0.24 - fy, 0.24 + fy, v));
      c = mix(c, trim, on);
      float r = max(0.05, fy);
      smBend.y += (smoothstep(0.24 - r * 2.0, 0.24, v) * 0.9 - (1.0 - smoothstep(0.0, r * 2.0, v)) * 0.7) * on;
      c *= 1.0 - 0.30 * smoothstep(sto - 0.42, sto, v) * step(vUvm.y, floor(vUvm.y) + 1.0);
    }
    if (vUvm.x > 0.0 && vUvm.x < n && n > 0.5) {
      vec2 hw = vec2(ww, wh) * 0.5, wc = vec2(bay * 0.5, wy + wh * 0.5);
      vec2 d2 = abs(m - wc) - hw;
      float d = max(d2.x, d2.y);
      // 窗套：窗洞外圈一道浅色边框，内外两侧磨圆
      float sw = 0.15;
      float frame = 1.0 - smoothstep(sw - fm, sw + fm, d);
      c = mix(c, trim, frame);
      vec2 g = d2.x > d2.y ? vec2(sign(m.x - wc.x), 0.0) : vec2(0.0, sign(m.y - wc.y));
      float rr = max(0.05, fm);
      float bend = (smoothstep(sw - rr * 1.6, sw, d) - (1.0 - smoothstep(0.0, rr * 1.4, d))) * frame * step(0.0, d) * (1.0 - smoothstep(0.12, 0.3, fm));
      smBend += (T * g.x + vec3(0.0, 1.0, 0.0) * g.y) * bend * 0.9;
      // 窗台：宽一点，下面一条影子
      float sill = inR(m, vec2(wc.x, wy - 0.13), vec2(hw.x + 0.24, 0.10), fm);
      c = mix(c, trim * 1.04, sill);
      smBend.y += sill * smoothstep(wy - 0.12, wy - 0.03, m.y) * 0.8;
      float under = inR(m, vec2(wc.x, wy - 0.38), vec2(hw.x + 0.2, 0.15), max(fm, 0.08)) * (1.0 - sill);
      c *= 1.0 - under * 0.30;
      // 窗洞：视线射进 0.26 米深的洞，打到玻璃还是侧壁
      float open = 1.0 - smoothstep(-fm, fm, d);
      if (open > 0.001) {
        vec3 V = normalize(vW - cameraPosition);
        float into = max(dot(V, -wn), 0.08);
        vec2 q = m + vec2(dot(V, T), V.y) / into * 0.26 * smoothstep(0.35, 0.10, fm);
        vec2 q2 = abs(q - wc) - hw;
        float qd = max(q2.x, q2.y);
        float glassOn = 1.0 - smoothstep(-fm, fm, qd);
        float rnd = h2(cell + vFac.z * 1.7), rnd2 = h2(cell * 1.7 + vFac.z + 9.0);
        // 侧壁：顶上最暗，窗台面最亮
        float topSide = step(q2.x, q2.y) * step(wc.y, q.y), sillSide = step(q2.x, q2.y) * step(q.y, wc.y);
        vec3 reveal = trim * (0.62 - topSide * 0.22 + sillSide * 0.25);
        // 玻璃：近似映出天空，叠一层斜向高光；有的窗拉着窗帘
        vec3 sky = sky0;
        vec3 room = mix(vec3(0.034, 0.062, 0.080), vec3(0.070, 0.118, 0.140), smoothstep(wc.y - hw.y, wc.y + hw.y, q.y));
        float curtain = step(0.62, rnd2) * step(0.52 - rnd * 0.34, abs(q.x - wc.x) / hw.x);
        float blind = step(rnd2, 0.16) * step(wc.y + hw.y * (0.1 + rnd * 0.6), q.y);
        room = mix(room, mix(vec3(0.62, 0.55, 0.45), vec3(0.42, 0.52, 0.60), rnd), max(curtain, blind) * 0.55);
        float fr = 0.16 + 0.62 * pow(1.0 - ndv, 3.0);
        vec3 gl = mix(room, sky, fr);
        float streak = smoothstep(0.0, 0.05, sin((q.x + q.y * 0.8) * 1.9 + rnd * 6.0) - 0.72) * 0.10;
        gl += sky * streak * (1.0 - uNight);
        // 窗框和竖梃
        float fr1 = smoothstep(-0.085 - fm, -0.085 + fm, qd);
        float nm = max(1.0, floor(ww / mull + 0.5)), mx = (q.x - wc.x + hw.x) / ww * nm;
        float vm = seam(mx, 1.0, 0.075 * nm / ww, fm * nm / ww) * step(0.4, mx) * step(mx, nm - 0.4);
        float hm = wh > 1.5 ? 1.0 - smoothstep(0.035 - fm * 0.5, 0.035 + fm, abs(q.y - wc.y - hw.y * 0.42)) : 0.0;
        float bars = clamp(max(fr1, max(vm, hm)), 0.0, 1.0);
        vec3 barc = vec3(0.80, 0.81, 0.80);
        vec3 inside = mix(gl, barc, bars);
        // 窗顶投下的影子
        inside *= mix(0.55, 1.0, smoothstep(0.0, 0.42, wc.y + hw.y - q.y));
        vec3 hole = mix(reveal, inside, glassOn);
        c = mix(c, hole, open);
        smBend *= 1.0 - open;
        float lit = step(rnd, 0.42) * uNight;
        smEmit += open * glassOn * (1.0 - bars) * lit * uGlowColor * (0.75 + rnd2 * 0.7) * (0.75 + 0.25 * smoothstep(wc.y - hw.y, wc.y + hw.y, q.y));
        smEmit += open * glassOn * (1.0 - bars) * sky * fr * 0.22 * (1.0 - uNight);
        if (open * glassOn > 0.5) smRough = 0.18;
      }
    }
    // 底层稍深，像手绘贴图那样往上变亮
    c *= mix(0.86, 1.03, smoothstep(0.0, 1.2, vUvm.y));
  }
  else if (${is('brick')}) c = smBrick(c, p, fw, side) * mix(0.96, 1.03, fbm2(p * 0.3));
  else if (${is('stone')}) c = smStone(c, p, fw);
  else if (${is('plaster', 'plaster_top', 'brick_top', 'decor')}) c = smPlaster(c, p);
  else if (${is('roof_tile')}) {
      // uvm.x 沿屋檐，uvm.y 从屋檐往屋脊
      float u = p.x, v = p.y, fu = fuv.x, fv = fuv.y;
      vec3 along = unit((r1 * ux.x + r2 * uy.x) * sign(det)), upSlope = unit((r1 * ux.y + r2 * uy.y) * sign(det));
      c *= 0.74;
      float P = 0.42, row = floor(v / P), t = fract(v / P);
      float uu = u + mod(row, 2.0) * 0.19, id = h2(vec2(floor(uu / 0.38), row));
      float a = 1.0 - smoothstep(0.10, 0.30, max(fv, fu));
      // 每片瓦：下沿亮、往上被上一片压住变暗，中间微微鼓起
      c *= 1.0 + a * ((id - 0.5) * 0.26 + (0.5 - t) * 0.34);
      float lip = (1.0 - smoothstep(0.02, 0.07 + fv, t * P)) * a;
      c *= 1.0 - seam(uu, 0.38, 0.04, fu) * a * 0.30;
      smBend -= upSlope * lip * 0.7;
      smBend += along * (fract(uu / 0.38) - 0.5) * a * 0.7;
      c *= 0.94 + fbm2(vP.xz * 0.25) * 0.14;
  }
  else if (${is('roof_metal')}) {
      vec3 gn = unit(cross(dFdx(vP), dFdy(vP)));
      float flatK = smoothstep(0.985, 0.95, abs(gn.y));
      vec2 dir = abs(gn.x) > abs(gn.z) ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
      float u = dot(vP.xz, dir), fu = fwidth(u);
      c *= 0.78;
      float a = flatK * (1.0 - smoothstep(0.16, 0.5, fu));
      float d = abs(fract(u / 0.8 + 0.5) - 0.5) * 0.8;
      float rib = (1.0 - smoothstep(0.05, 0.09 + fu, d)) * a;
      c *= 1.0 + rib * 0.12;
      smBend += vec3(dir.x, 0.0, dir.y) * sign(fract(u / 0.8 + 0.5) - 0.5) * rib * 0.7;
      c *= 0.96 + fbm2(vP.xz * 0.2) * 0.09;
      smRough = 0.5;
  }
  else if (${is('glass', 'window')}) {
    // 地标的玻璃：整片窗洞外圈是窗框，中间每 1 米一根细竖梃
    float e = min(min(vOcc.x, vOcc.y), min(vOcc.z, vOcc.w));
    vec3 V = normalize(vW - cameraPosition);
    vec2 cell = floor(p + 0.001);
    float rnd = h2(cell + 5.0);
    vec3 sky = sky0;
    vec3 room = mix(vec3(0.038, 0.066, 0.084), vec3(0.078, 0.126, 0.148), rnd * 0.5 + 0.25) * 0.8 + c * 0.12;
    float fr = 0.18 + 0.60 * pow(1.0 - ndv, 3.0);
    vec3 gl = mix(room, sky, fr);
    gl += sky * smoothstep(0.0, 0.05, sin((p.x + p.y * 0.8) * 1.5) - 0.76) * 0.09 * (1.0 - uNight);
    float bars = max(1.0 - smoothstep(0.09 - fw * 0.5, 0.09 + fw, e), max(seam(p.x, 1.0, 0.06, fw), seam(p.y, 1.0, 0.045, fw) * 0.8));
    c = mix(gl, vec3(0.70, 0.72, 0.73), clamp(bars, 0.0, 1.0) * side);
    smRough = mix(0.16, 0.6, bars);
    float lit = max(vGlow, step(rnd, 0.12)) * uNight;
    smEmit += (1.0 - bars) * lit * uGlowColor * (0.7 + rnd * 0.6) + (1.0 - bars) * sky * fr * 0.22 * (1.0 - uNight);
  }
  else if (${is('wood', 'planks')}) {
    float id = h2(vec2(floor(p.x / 0.26), 2.0));
    c *= 0.93 + id * 0.16 + (ns(vec2(p.x * 9.0, p.y * 0.8)) - 0.5) * 0.10;
    c *= 1.0 - seam(p.x, 0.26, 0.022, fw) * 0.35;
  }
  else if (${is('paving', 'floor_tile')}) {
    vec2 g = vW.xz / 1.2; float row = floor(g.y); g.x += mod(row, 2.0) * 0.5;
    float fg = max(fwidth(vW.x), fwidth(vW.z)) ;
    c *= 0.95 + (h2(floor(g)) - 0.5) * 0.11 * (1.0 - smoothstep(0.2, 0.8, fg)) + (fbm2(vW.xz * 0.16) - 0.5) * 0.12;
    c *= 1.0 - max(seam(g.x, 1.0, 0.035, fg / 1.2), seam(g.y, 1.0, 0.035, fg / 1.2)) * 0.22;
    smRough = 0.9;
  }
  else if (${is('asphalt')}) { c *= 0.95 + (fbm2(vW.xz * 0.35) - 0.5) * 0.12 + (h2(floor(vW.xz * 14.0)) - 0.5) * 0.05 * (1.0 - smoothstep(20.0, 60.0, dist)); smRough = 0.92; }
  else if (${is('grass_top', 'grass_side')}) {
    // 大块深浅 + 小笔触，像手绘的草地
    float a = fbm2(vW.xz * 0.045), b2 = fbm2(vW.xz * 0.33 + 4.0), k = ns(vW.xz * vec2(2.6, 1.7)) ;
    c *= 0.84 + a * 0.26 + (b2 - 0.5) * 0.22 + (k - 0.5) * 0.16 * (1.0 - smoothstep(25.0, 90.0, dist));
    c = mix(c, c * vec3(1.35, 1.10, 0.55), smoothstep(0.45, 0.85, a) * 0.42);
#ifndef SM_INDOOR
    if (${is('grass_side')}) { float stripe = step(0.5, fract((vW.x + vW.z * 0.15) / 9.0)); c *= 0.95 + stripe * 0.10; }
#endif
    c = mix(c, vec3(0.52, 0.42, 0.20) * (0.75 + b2 * 0.4), uDry * (0.6 + a * 0.3));
    smRough = 1.0;
  }
  else if (${is('leaves', 'leaves_evergreen', 'leaves_ginkgo', 'leaves_blossom')}) {
    float k = fbm2(vW.xz * 2.1 + vW.y * 1.9), kk = ns(vW.xy * 5.0 + vW.z * 4.1);
    c = c * 1.5 * (0.55 + k * 0.55 + kk * 0.30) * mix(0.7, 1.2, clamp(wn.y * 0.5 + 0.5, 0.0, 1.0));
#ifdef SM_SWAY
    c = mix(c, vec3(0.42, 0.33, 0.13) * (0.7 + k * 0.6), uDry * 0.85); // 草叶跟草地一起枯黄
#endif
    smRough = 1.0;
  }
  else if (${is('sand')}) { c *= 0.95 + (fbm2(vW.xz * 0.5) - 0.5) * 0.10 + sin(vW.x * 2.2 + ns(vW.xz * 0.6) * 5.0) * 0.012; smRough = 1.0; }
  else if (${is('bark')}) c *= 1.1 * (0.85 + ns(vec2(p.x * 7.0, p.y * 0.9)) * 0.3);
#ifndef SM_INDOOR
  else if (${is('water')} && wn.y > 0.5) {
    float w1 = fbm2(vW.xz * 0.35 + uTime * vec2(0.10, 0.07)), w2 = fbm2(vW.xz * 0.9 - uTime * vec2(0.09, 0.13));
    float cau = smoothstep(0.045, 0.0, abs(w1 - 0.5)) * 0.6 + smoothstep(0.03, 0.0, abs(w2 - 0.52)) * 0.4;
    c = mix(c * 0.62, c * 1.15, w1) + vec3(0.30, 0.42, 0.42) * cau * 0.30 * (1.0 - smoothstep(60.0, 220.0, dist));
    smEmit += uSkyHor * (0.05 + 0.42 * pow(1.0 - ndv, 3.0));
    smBend.xz += (vec2(w1, w2) - 0.5) * 0.35;
    smRough = 0.22;
  }
#endif

  // ---- 棱和角 ----
  float near = 1.0 - smoothstep(70.0, 200.0, dist);
  {
    for (int i = 0; i < 4; i++) {
      float d = vBev[i];
      if (d > 3.0) continue;
      float r = clamp(length(vec2(bx[i], by[i])) * 1.1, 0.075, 0.4);
      float t = 1.0 - smoothstep(0.0, r, d);
      if (t <= 0.0) continue;
      vec3 grad = (r1 * bx[i] + r2 * by[i]) * sign(det) / max(abs(det), 1e-7);
      smBend -= unit(grad) * t * 0.85 * near;
      c *= 1.0 + t * 0.16 * near;
    }
    float ao = 1.0;
    for (int i = 0; i < 4; i++) ao *= mix(0.56, 1.0, smoothstep(-0.05, 1.15, vOcc[i]));
    if (!(${is('glass', 'window')})) c *= mix(ao, 1.0, 0.12);
  }
  // 雨雪
#if !defined(SM_INDOOR) && !defined(SM_SHELTERED)
  float up = smoothstep(0.5, 0.9, wn.y);
  bool sheltered = ${is('water', 'glass', 'window')} || vTile > ${FACADE}.0 - 0.5;
  bool hard = ${is('asphalt', 'paving')};
  if (!sheltered) {
    float sn = fbm2(vW.xz * 0.24) * 0.8 + ns(vW.xz * 1.6) * 0.2;
    float amount = uSnow * (hard ? 0.62 : 1.0);
    float white = smoothstep(1.0 - amount * 1.2, 1.16 - amount * 1.2, sn) * up * step(0.01, uSnow);
    c = mix(c, vec3(0.86, 0.90, 0.96), white);
    float wet = uWet * (1.0 - white);
    c *= 1.0 - wet * (hard ? 0.40 : 0.20) * mix(0.5, 1.0, up);
    if (hard) {
      float pud = smoothstep(0.60, 0.70, fbm2(vW.xz * 0.35)) * wet * up;
      smEmit += uSkyHor * pud * (0.06 + 0.55 * pow(1.0 - ndv, 3.0));
      if (pud > 0.3) smRough = 0.2;
    }
  }
#endif
  if (${is('glass_clear')}) diffuseColor.a = 0.14 + 0.3 * pow(1.0 - ndv, 3.0);
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (smRough >= 0.0) roughnessFactor = smRough;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (dot(smBend, smBend) > 1e-6) normal = unit(normal + (viewMatrix * vec4(smBend, 0.0)).xyz * faceDirection);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef SM_INDOOR
totalEmissiveRadiance += diffuseColor.rgb * vGlow * 1.3;
#else
totalEmissiveRadiance += smEmit;
if (!(${is('glass', 'window')}) && vTile < ${FACADE}.0 - 0.5) totalEmissiveRadiance += uGlowColor * vGlow * uNight * 1.3;
#endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
{ // 天空色的边缘光，把轮廓从背景里托出来
  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
  outgoingLight += uSkyHor * rim * 0.10 * (1.0 - uNight * 0.8) * clamp(vN.y * 0.5 + 0.7, 0.0, 1.0);
}
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () =>
    `smooth-${['transparent', 'indoor', 'sway', 'simple', 'sheltered'].map((k) => (opts[k] ? 1 : 0)).join('')}`;
  return mat;
}
