// 校园平面图（2D canvas），小地图的底图。
const AREA_COLORS = {
  grass: '#7fb069',
  forest: '#4f8a46',
  garden: '#9cc97a',
  water: '#5a9bd4',
  pitch: '#62a85a',
  track: '#c0624a',
  plaza: '#d8cfbd',
  yard: '#cfcabc',
  parking: '#a8a49c',
  sand: '#e3d19a',
};
const BUILDING_COLORS = {
  teaching: '#e7dcc8',
  dormitory: '#d9a679',
  library: '#c9b28f',
  sports: '#b9c6d3',
  canteen: '#e2c08d',
  office: '#cfcac0',
  residential: '#d6b8a0',
  other: '#cbc5ba',
};
const ROAD_COLORS = { major: '#6b6b6b', minor: '#8a8580', service: '#9b958c', path: '#c9b993', steps: '#b8a98a' };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} campus
 * @param {{padding?:number, width?:number, height?:number, dpr?:number, view?:{cx:number, cz:number, scale:number}, labels?:boolean}} [opts]
 *   view：固定视图（画布中心对应的世界坐标 cx/cz，单位 米；scale = 像素/米）；不给就自动铺满
 * @returns {{toCanvas:(x:number,z:number)=>[number,number], scale:number}}
 */
export function drawPlan(canvas, campus, opts = {}) {
  const dpr = opts.dpr ?? (opts.width ? 1 : window.devicePixelRatio || 1);
  const w = opts.width ?? canvas.clientWidth,
    h = opts.height ?? canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = opts.padding ?? 16;
  const b = campus.bounds;
  const v = opts.view;
  const scale = v ? v.scale : Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxZ - b.minZ));
  const ox = v ? w / 2 - v.cx * scale : (w - (b.maxX - b.minX) * scale) / 2 - b.minX * scale;
  const oz = v ? h / 2 - v.cz * scale : (h - (b.maxZ - b.minZ) * scale) / 2 - b.minZ * scale;
  const T = (x, z) => [ox + x * scale, oz + z * scale];

  ctx.fillStyle = '#c8d6a8';
  ctx.fillRect(0, 0, w, h);
  const poly = (ring, holes = []) => {
    ctx.beginPath();
    for (const r of [ring, ...holes])
      r.forEach(([x, z], i) => {
        const [px, pz] = T(x, z);
        i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz);
      });
    ctx.fill('evenodd');
  };
  const line = (pts, width) => {
    ctx.lineWidth = Math.max(1, width * scale);
    ctx.beginPath();
    pts.forEach(([x, z], i) => {
      const [px, pz] = T(x, z);
      i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz);
    });
    ctx.stroke();
  };
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const a of campus.areas) {
    ctx.fillStyle = AREA_COLORS[a.kind];
    poly(a.polygon, a.holes);
  }
  ctx.strokeStyle = AREA_COLORS.water;
  for (const w of campus.waterways) line(w.points, w.width);
  for (const r of campus.roads) {
    ctx.strokeStyle = ROAD_COLORS[r.kind];
    line(r.points, r.width);
  }
  ctx.fillStyle = '#3f7a3a';
  for (const [x, z] of campus.trees) {
    const [px, pz] = T(x, z);
    ctx.fillRect(px - 1.5, pz - 1.5, 3, 3);
  }
  for (const bd of campus.buildings) {
    ctx.fillStyle = BUILDING_COLORS[bd.kind];
    poly(bd.footprint, bd.holes);
    ctx.strokeStyle = 'rgba(60,50,40,.5)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  if (opts.labels) drawLabels(ctx, campus, T, scale, w, h);
  return { toCanvas: T, scale };
}

/** 建筑名称：只画放得下的，越大的建筑越优先，互相不重叠 */
function drawLabels(ctx, campus, T, scale, w, h) {
  const items = campus.buildings
    .filter((b) => b.name)
    .map((b) => {
      let x0 = Infinity,
        x1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
      for (const [x, z] of b.footprint) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      return { name: b.name, x: (x0 + x1) / 2, z: (z0 + z1) / 2, size: (x1 - x0) * (z1 - z0) };
    })
    .sort((a, b) => b.size - a.size);
  ctx.font = '600 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.fillStyle = '#2b2620';
  const placed = [];
  for (const it of items) {
    if (Math.sqrt(it.size) * scale < 18) continue;
    const [px, py] = T(it.x, it.z);
    if (px < 0 || py < 0 || px > w || py > h) continue;
    const tw = ctx.measureText(it.name).width + 6;
    const r = { x0: px - tw / 2, x1: px + tw / 2, y0: py - 9, y1: py + 9 };
    if (placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0)) continue;
    placed.push(r);
    ctx.strokeText(it.name, px, py);
    ctx.fillText(it.name, px, py);
  }
}
