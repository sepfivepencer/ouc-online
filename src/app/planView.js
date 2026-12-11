// 校园平面图（2D canvas），小地图的底图。
const AREA_COLORS = {
  grass: '#7fb069', forest: '#4f8a46', garden: '#9cc97a', water: '#5a9bd4', pitch: '#62a85a',
  track: '#c0624a', plaza: '#d8cfbd', parking: '#a8a49c', sand: '#e3d19a'
};
const BUILDING_COLORS = {
  teaching: '#e7dcc8', dormitory: '#d9a679', library: '#c9b28f', sports: '#b9c6d3',
  canteen: '#e2c08d', office: '#cfcac0', residential: '#d6b8a0', other: '#cbc5ba'
};
const ROAD_COLORS = { major: '#6b6b6b', minor: '#8a8580', service: '#9b958c', path: '#c9b993', steps: '#b8a98a' };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} campus
 * @param {{padding?:number}} [opts]
 * @returns {{toCanvas:(x:number,z:number)=>[number,number], scale:number}}
 */
export function drawPlan(canvas, campus, opts = {}) {
  const dpr = opts.width ? 1 : window.devicePixelRatio || 1;
  const w = opts.width ?? canvas.clientWidth, h = opts.height ?? canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = opts.padding ?? 16;
  const b = campus.bounds;
  const scale = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxZ - b.minZ));
  const ox = (w - (b.maxX - b.minX) * scale) / 2 - b.minX * scale;
  const oz = (h - (b.maxZ - b.minZ) * scale) / 2 - b.minZ * scale;
  const T = (x, z) => [ox + x * scale, oz + z * scale];

  ctx.fillStyle = '#c8d6a8';
  ctx.fillRect(0, 0, w, h);
  const poly = (ring, holes = []) => {
    ctx.beginPath();
    for (const r of [ring, ...holes]) r.forEach(([x, z], i) => { const [px, pz] = T(x, z); i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz); });
    ctx.fill('evenodd');
  };
  const line = (pts, width) => {
    ctx.lineWidth = Math.max(1, width * scale);
    ctx.beginPath();
    pts.forEach(([x, z], i) => { const [px, pz] = T(x, z); i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz); });
    ctx.stroke();
  };
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const a of campus.areas) { ctx.fillStyle = AREA_COLORS[a.kind]; poly(a.polygon, a.holes); }
  ctx.strokeStyle = AREA_COLORS.water;
  for (const w of campus.waterways) line(w.points, w.width);
  for (const r of campus.roads) { ctx.strokeStyle = ROAD_COLORS[r.kind]; line(r.points, r.width); }
  ctx.fillStyle = '#3f7a3a';
  for (const [x, z] of campus.trees) { const [px, pz] = T(x, z); ctx.fillRect(px - 1.5, pz - 1.5, 3, 3); }
  for (const bd of campus.buildings) {
    ctx.fillStyle = BUILDING_COLORS[bd.kind];
    poly(bd.footprint, bd.holes);
    ctx.strokeStyle = 'rgba(60,50,40,.5)'; ctx.lineWidth = 0.6; ctx.stroke();
  }
  return { toCanvas: T, scale };
}
