// 云的着色器函数：天空画云、星星和月亮判断自己有没有被云挡住，用的是同一个公式。
export const CLOUD_GLSL = `
uniform float uCloud, uSoft; uniform vec2 uDrift;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.)*.27 + vn(p*4.1+3.)*.15 + vn(p*8.3)*.08; }
float cloudThreshold(){ return mix(0.78, 0.18, uCloud); }
// 投影到云层平面；方块画风再按格子取整，得到方块感的云
vec2 cloudCell(vec3 dir){ vec2 p = dir.xz / (dir.y + 0.10) * 1.7 + uDrift; return mix(floor(p * 14.0) / 14.0, p, uSoft); }
float cloudField(vec3 dir, vec2 cell){
  vec2 p = dir.xz / (dir.y + 0.10) * 1.7 + uDrift;
  float n = fbm(cell);
  return mix(n, n * 0.86 + vn(p * 13.0) * 0.09 + vn(p * 27.0) * 0.05, uSoft); // 细腻画风：边缘多一层小云团
}
float cloudCover(vec3 dir, float n){ float th = cloudThreshold(); return smoothstep(th, th + mix(0.10, 0.075, uSoft), n) * smoothstep(0.015, 0.16, dir.y); }
float cloudAt(vec3 dir){ return dir.y > 0.015 ? cloudCover(dir, cloudField(dir, cloudCell(dir))) : 0.0; }
`;
