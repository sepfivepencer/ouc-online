// 像素校园地图：程序化绘制的示意地图（非真实比例），Canvas 渲染
'use strict';
(function () {
  const T = 16;            // 每格像素（世界坐标）
  const W = 60, H = 44;    // 地图尺寸（格）

  // 地点：x,y,w,h 以格为单位。kind: building | open | water
  const PLACES = [
    { id: 'admin',   name: '行政楼',     x: 26, y: 3,  w: 10, h: 5, wall: '#d9d2c3', roof: '#8a3b32', kind: 'building', desc: '学校行政办公所在地，办事、盖章、咨询都在这里。' },
    { id: 'library', name: '图书馆',     x: 24, y: 11, w: 13, h: 7, wall: '#e8e1cf', roof: '#0b4f8a', kind: 'building', desc: '校区的学习中心。自习占座、借书还书、研讨间预约。' },
    { id: 'teach1',  name: '第一教学楼', x: 7,  y: 10, w: 11, h: 6, wall: '#e3d6bd', roof: '#7a5236', kind: 'building', desc: '公共课主要教室，早八人的聚集地。' },
    { id: 'teach2',  name: '第二教学楼', x: 7,  y: 23, w: 11, h: 5, wall: '#e3d6bd', roof: '#7a5236', kind: 'building', desc: '专业课教室与小班研讨室。' },
    { id: 'lab',     name: '实验楼',     x: 41, y: 11, w: 10, h: 6, wall: '#cfd8df', roof: '#3d5a73', kind: 'building', desc: '海洋、化学、生物等学科实验室所在楼宇。' },
    { id: 'canteen', name: '学生食堂',   x: 41, y: 23, w: 9,  h: 5, wall: '#f0d9b5', roof: '#c05a2b', kind: 'building', desc: '一楼大众餐，二楼风味档口。今天吃什么？' },
    { id: 'gym',     name: '体育馆',     x: 49, y: 2,  w: 8,  h: 6, wall: '#d4dde8', roof: '#2a6f97', kind: 'building', desc: '篮球、羽毛球、乒乓球场馆，体测也在这里。' },
    { id: 'dorm',    name: '学生宿舍区', x: 3,  y: 31, w: 17, h: 5, wall: '#efe4d2', roof: '#9c6b3e', kind: 'building', desc: '宿舍区。快递、外卖、熄灯、舍友——生活的一切。' },
    { id: 'field',   name: '田径场',     x: 39, y: 30, w: 15, h: 6, kind: 'open', desc: '夜跑、军训、运动会，还有看海风吹过的晚霞。' },
    { id: 'lake',    name: '校园湖',     x: 2,  y: 2,  w: 11, h: 5, kind: 'water', desc: '湖边长椅适合背单词，也适合发呆。' },
    { id: 'gate',    name: '校门',       x: 27, y: 34, w: 8,  h: 2, kind: 'gate', desc: '校区正门，出门左转去公交站。' },
    { id: 'beach',   name: '海滨步道',   x: 0,  y: 37, w: 60, h: 2, kind: 'open', desc: '西海岸的海就在身边。赶海、看日落、吹海风。' },
  ];

  // 道路：[x, y, w, h]
  const ROADS = [
    [1, 20, 57, 2], [30, 1, 2, 34], [18, 9, 35, 2], [19, 9, 2, 28], [37, 9, 2, 28],
    [1, 29, 37, 2], [39, 21, 2, 3], [11, 16, 2, 4], [11, 28, 2, 3], [45, 17, 2, 3], [45, 28, 2, 2], [52, 8, 2, 1],
  ];

  const solid = new Uint8Array(W * H);
  const isSea = (x, y) => y >= 39 || (x >= 58 && y >= 30);

  // ---------- 生成静态底图 ----------
  const world = document.createElement('canvas');
  world.width = W * T; world.height = H * T;
  const g = world.getContext('2d');

  let seed = 20190901;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const inRect = (x, y, r) => x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
  const onRoad = (x, y) => ROADS.some(r => inRect(x, y, r));
  const placeAt = (x, y) => PLACES.find(p => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);

  function drawWorld() {
    // 草地 + 噪点
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = rand();
      px(x * T, y * T, T, T, v < .5 ? '#5aa04f' : '#55994a');
      if (v > .85) { px(x * T + 4, y * T + 6, 2, 2, '#6fb862'); px(x * T + 10, y * T + 11, 2, 2, '#6fb862'); }
    }
    // 海与沙滩
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (isSea(x, y)) {
        px(x * T, y * T, T, T, y >= 41 ? '#1f6fb0' : '#2f86c6');
        if (rand() > .7) px(x * T + 3, y * T + 7, 6, 1, '#8fd3f5');
        solid[y * W + x] = 1;
      } else if (y >= 37 || (x >= 56 && y >= 28)) {
        px(x * T, y * T, T, T, (x + y) % 2 ? '#f3dfae' : '#efd8a2');
        if (rand() > .9) px(x * T + 6, y * T + 6, 2, 2, '#e0c27f');
      }
    }
    // 道路
    for (const r of ROADS) {
      px(r[0] * T, r[1] * T, r[2] * T, r[3] * T, '#c9c3b6');
      for (let x = r[0]; x < r[0] + r[2]; x++) for (let y = r[1]; y < r[1] + r[3]; y++) {
        px(x * T, y * T, T, 1, '#bdb6a8'); px(x * T, y * T, 1, T, '#bdb6a8');
      }
    }
    // 地点
    for (const p of PLACES) drawPlace(p);
    // 树
    for (let i = 0; i < 260; i++) {
      const x = Math.floor(rand() * W), y = Math.floor(rand() * 37);
      if (onRoad(x, y) || placeAt(x, y) || solid[y * W + x] || isSea(x, y) || y >= 36) continue;
      // 不挡住建筑前门区域
      if (PLACES.some(p => p.kind === 'building' && x >= p.x - 1 && x <= p.x + p.w && y >= p.y - 1 && y <= p.y + p.h + 1)) continue;
      drawTree(x * T, y * T);
      solid[y * W + x] = 1;
    }
  }

  function drawTree(x, y) {
    px(x + 7, y + 10, 2, 5, '#6b4a2b');
    px(x + 3, y + 3, 10, 8, '#2f7a3a');
    px(x + 5, y + 1, 6, 2, '#2f7a3a');
    px(x + 4, y + 4, 4, 3, '#3f9449');
    px(x + 2, y + 14, 12, 2, 'rgba(0,0,0,.15)');
  }

  function drawPlace(p) {
    const X = p.x * T, Y = p.y * T, Wd = p.w * T, Ht = p.h * T;
    if (p.kind === 'water') {
      px(X + 4, Y + 4, Wd - 8, Ht - 8, '#d8cfa8');
      px(X + 8, Y + 8, Wd - 16, Ht - 16, '#3a95d0');
      for (let i = 0; i < 12; i++) px(X + 14 + rand() * (Wd - 34), Y + 12 + rand() * (Ht - 26), 6, 1, '#9fdcf7');
      for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) solid[y * W + x] = 1;
      return;
    }
    if (p.id === 'field') {
      px(X, Y, Wd, Ht, '#b8483a');
      px(X + 12, Y + 12, Wd - 24, Ht - 24, '#3f9a48');
      for (let i = 0; i < Wd - 24; i += 16) px(X + 12 + i, Y + 12, 8, Ht - 24, '#47a650');
      g.strokeStyle = '#fff'; g.lineWidth = 1;
      g.strokeRect(X + 6.5, Y + 6.5, Wd - 13, Ht - 13);
      g.strokeRect(X + Wd / 2 - 20.5, Y + Ht / 2 - 14.5, 41, 29);
      return;
    }
    if (p.id === 'beach') return;
    if (p.kind === 'gate') {
      px(X, Y + 4, 16, Ht - 4, '#8a7a66'); px(X + Wd - 16, Y + 4, 16, Ht - 4, '#8a7a66');
      px(X, Y, Wd, 10, '#0b4f8a'); px(X + 4, Y + 3, Wd - 8, 4, '#f3e9c8');
      for (let y = p.y; y < p.y + p.h; y++) { solid[y * W + p.x] = 1; solid[y * W + p.x + p.w - 1] = 1; }
      return;
    }
    // 建筑：阴影、墙、屋顶、窗、门
    px(X + 4, Y + 6, Wd, Ht, 'rgba(0,0,0,.22)');
    px(X, Y, Wd, Ht, p.wall);
    px(X, Y, Wd, 14, p.roof);
    px(X, Y + 14, Wd, 2, 'rgba(0,0,0,.25)');
    px(X + 2, Y + 2, Wd - 4, 2, 'rgba(255,255,255,.25)');
    const rows = Math.max(1, Math.floor((Ht - 30) / 14));
    for (let r = 0; r < rows; r++) for (let wx = X + 8; wx < X + Wd - 10; wx += 14) {
      px(wx, Y + 20 + r * 14, 8, 8, '#4a7aa6'); px(wx, Y + 20 + r * 14, 8, 3, '#8ec3e8');
    }
    if (p.id === 'dorm') { // 宿舍：分成几栋
      for (let i = 1; i < 3; i++) px(X + (Wd / 3) * i - 4, Y, 8, Ht, '#5aa04f');
    }
    const door = doorOf(p);
    px(door.x * T - 2, (p.y + p.h) * T - 12, 20, 12, '#5a3b22');
    px(door.x * T + 7, (p.y + p.h) * T - 12, 2, 12, '#3b2614');
    for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) solid[y * W + x] = 1;
  }

  function doorOf(p) {
    if (p.kind === 'building') return { x: p.x + Math.floor(p.w / 2), y: p.y + p.h };
    if (p.kind === 'water') return { x: p.x + Math.floor(p.w / 2), y: p.y + p.h };
    return { x: p.x + Math.floor(p.w / 2), y: p.y + Math.floor(p.h / 2) };
  }

  drawWorld();

  // ---------- 运行时 ----------
  const canvas = document.getElementById('map');
  const ctx = canvas.getContext('2d');
  let zoom = 2, dpr = 1;
  const me = { x: 31 * T, y: 32 * T, dir: 0, step: 0, name: '游客', color: '#2f7dd1' };
  let target = null, targetPlace = null;
  const keys = new Set();
  let others = [];
  let markers = {};
  let nearPlace = null;
  let paused = false;
  const handlers = { near: () => {}, enter: () => {} };

  function resize() {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(innerWidth * dpr); canvas.height = Math.floor(innerHeight * dpr);
    zoom = innerWidth < 640 ? 1.5 : innerWidth < 1700 ? 2 : 2.5;
  }
  addEventListener('resize', resize); resize();

  const blocked = (wx, wy) => {
    // 以脚底 8x6 的碰撞盒检测
    const pts = [[wx - 4, wy - 3], [wx + 4, wy - 3], [wx - 4, wy + 2], [wx + 4, wy + 2]];
    return pts.some(([x, y]) => {
      const tx = Math.floor(x / T), ty = Math.floor(y / T);
      return tx < 0 || ty < 0 || tx >= W || ty >= H || solid[ty * W + tx];
    });
  };

  function camera() {
    const vw = canvas.width / (zoom * dpr), vh = canvas.height / (zoom * dpr);
    let cx = me.x - vw / 2, cy = me.y - vh / 2;
    cx = Math.max(0, Math.min(W * T - vw, cx)); cy = Math.max(0, Math.min(H * T - vh, cy));
    if (vw > W * T) cx = (W * T - vw) / 2;
    if (vh > H * T) cy = (H * T - vh) / 2;
    return { cx, cy, vw, vh };
  }

  function placeNear(x, y) {
    const tx = x / T, ty = y / T;
    let best = null, bestD = 1.6;
    for (const p of PLACES) {
      const dx = Math.max(p.x - tx, 0, tx - (p.x + p.w));
      const dy = Math.max(p.y - ty, 0, ty - (p.y + p.h));
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  let last = performance.now();
  function tick(t) {
    const dt = Math.min(50, t - last) / 1000; last = t;
    if (!paused) update(dt);
    draw(t);
    requestAnimationFrame(tick);
  }

  function update(dt) {
    let vx = 0, vy = 0;
    if (keys.has('ArrowLeft') || keys.has('a')) vx -= 1;
    if (keys.has('ArrowRight') || keys.has('d')) vx += 1;
    if (keys.has('ArrowUp') || keys.has('w')) vy -= 1;
    if (keys.has('ArrowDown') || keys.has('s')) vy += 1;
    if (vx || vy) { target = null; targetPlace = null; }
    else if (target) {
      const dx = target.x - me.x, dy = target.y - me.y, d = Math.hypot(dx, dy);
      if (d < 3) {
        target = null;
        if (targetPlace) { const p = targetPlace; targetPlace = null; handlers.enter(p); }
      } else { vx = dx / d; vy = dy / d; }
    }
    const speed = 90;
    if (vx || vy) {
      const n = Math.hypot(vx, vy); vx /= n; vy /= n;
      const nx = me.x + vx * speed * dt, ny = me.y + vy * speed * dt;
      let moved = false;
      if (!blocked(nx, me.y)) { me.x = nx; moved = true; }
      if (!blocked(me.x, ny)) { me.y = ny; moved = true; }
      if (!moved && target) { // 被挡住：放弃寻路，如有目标地点且已靠近则直接进入
        if (targetPlace && placeNear(me.x, me.y) === targetPlace) handlers.enter(targetPlace);
        target = null; targetPlace = null;
      }
      me.step += dt * 10;
      me.dir = Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? 3 : 2) : (vy > 0 ? 0 : 1);
    }
    const p = placeNear(me.x, me.y);
    if (p !== nearPlace) { nearPlace = p; handlers.near(p); }
  }

  function drawPerson(x, y, color, name, step, dir, alpha) {
    ctx.globalAlpha = alpha;
    const bob = Math.floor(step) % 2;
    ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.fillRect(x - 5, y + 1, 10, 3);
    ctx.fillStyle = '#2b2b3a'; ctx.fillRect(x - 4, y - 4, 3, 4 - bob); ctx.fillRect(x + 1, y - 4, 3, 3 + bob);
    ctx.fillStyle = color; ctx.fillRect(x - 5, y - 11, 10, 8);
    ctx.fillStyle = '#f5cfa8'; ctx.fillRect(x - 4, y - 18, 8, 7);
    ctx.fillStyle = '#2b1d14'; ctx.fillRect(x - 4, y - 19, 8, 3);
    if (dir === 0) { ctx.fillStyle = '#222'; ctx.fillRect(x - 2, y - 15, 1, 2); ctx.fillRect(x + 1, y - 15, 1, 2); }
    if (dir === 2) { ctx.fillStyle = '#222'; ctx.fillRect(x - 3, y - 15, 1, 2); }
    if (dir === 3) { ctx.fillStyle = '#222'; ctx.fillRect(x + 2, y - 15, 1, 2); }
    ctx.globalAlpha = 1;
  }

  function label(text, sx, sy, bg, fg, size) {
    ctx.font = `bold ${size}px "PingFang SC","Microsoft YaHei",sans-serif`;
    const w = ctx.measureText(text).width + 10 * dpr;
    ctx.fillStyle = bg; ctx.fillRect(sx - w / 2, sy - size - 4 * dpr, w, size + 8 * dpr);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, sx, sy - size / 2);
  }

  function draw(t) {
    const { cx, cy } = camera();
    const s = zoom * dpr;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1f6fb0'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);
    ctx.drawImage(world, 0, 0);
    // 海浪动画
    const wave = Math.sin(t / 600) * 2;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (let x = 0; x < W * T; x += 24) ctx.fillRect(x + wave * 3, 39 * T + 1 + wave, 12, 1);
    // 其他在线同学
    for (const o of others) drawPerson(o.x, o.y, o.color, o.nickname, 0, 0, .75);
    drawPerson(Math.round(me.x), Math.round(me.y), me.color, me.name, me.step, me.dir, 1);
    if (target) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(target.x - 3, target.y - 2, 6, 4); }

    // 屏幕空间文字
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const toScreen = (wx, wy) => [(wx - cx) * s, (wy - cy) * s];
    for (const p of PLACES) {
      if (p.id === 'beach') { const [x, y] = toScreen(46 * T, 38.3 * T); label('🌊 ' + p.name, x, y, 'rgba(11,79,138,.85)', '#fff', 12 * dpr); continue; }
      const [x, y] = toScreen((p.x + p.w / 2) * T, p.y * T + (p.kind === 'building' ? -2 : p.h * T / 2 + 6));
      const hl = p === nearPlace;
      label(p.name + (markers[p.id] ? ` 📌${markers[p.id]}` : ''), x, y, hl ? '#f0a32a' : 'rgba(255,253,247,.92)', '#1d2433', 12 * dpr);
    }
    for (const o of others) { const [x, y] = toScreen(o.x, o.y - 22); label(o.nickname, x, y, 'rgba(0,0,0,.45)', '#fff', 10 * dpr); }
    const [mx, my] = toScreen(me.x, me.y - 22); label(me.name, mx, my, 'rgba(11,79,138,.9)', '#fff', 11 * dpr);
  }

  addEventListener('keydown', (e) => {
    if (paused || /input|textarea|select/i.test(document.activeElement?.tagName)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'e' && nearPlace) { handlers.enter(nearPlace); return; }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
  addEventListener('blur', () => keys.clear());

  canvas.addEventListener('click', (e) => {
    if (paused) return;
    const { cx, cy } = camera();
    const wx = e.clientX / zoom + cx, wy = e.clientY / zoom + cy;
    const tx = Math.floor(wx / T), ty = Math.floor(wy / T);
    const p = PLACES.find(p => tx >= p.x && tx < p.x + p.w && ty >= p.y && ty < p.y + p.h);
    if (p && p.id !== 'beach' && p.id !== 'field') {
      const d = doorOf(p);
      target = { x: d.x * T + 8, y: (p.kind === 'gate' ? d.y : d.y + 0.7) * T };
      targetPlace = p;
      if (placeNear(me.x, me.y) === p) { target = null; targetPlace = null; handlers.enter(p); }
    } else {
      target = { x: wx, y: wy }; targetPlace = p || null;
    }
  });

  requestAnimationFrame(tick);

  window.CampusMap = {
    PLACES,
    placeById: (id) => PLACES.find(p => p.id === id),
    on(evt, fn) { handlers[evt] = fn; },
    setMe(name, color) { me.name = name; me.color = color; },
    getPos: () => ({ x: Math.round(me.x), y: Math.round(me.y) }),
    setOthers(list) { others = list; },
    setMarkers(m) { markers = m; },
    pause(v) { paused = v; keys.clear(); },
    teleport(id) {
      const p = PLACES.find(p => p.id === id); if (!p) return;
      const d = doorOf(p);
      me.x = d.x * T + 8; me.y = (d.y + (p.kind === 'building' || p.kind === 'water' ? 1 : 0.5)) * T;
      if (p.id === 'beach') { me.x = 46 * T; me.y = 37.6 * T; }
      if (p.id === 'field') { me.y = (p.y - 0.5) * T; }
    },
  };
})();
