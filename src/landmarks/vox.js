// MagicaVoxel .vox 解析器（支持 150/200 版本、多模型 + 场景图 nTRN/nGRP/nSHP）。
// 只读几何、调色板和平移；旋转（_r）不支持，遇到会给出警告。

/**
 * @typedef {Object} VoxModel
 * @property {string} name
 * @property {[number,number,number]} size      [x,y,z]
 * @property {Uint8Array} xyzi                  每 4 字节一个体素：x, y, z, 颜色编号
 * @property {[number,number,number]} min       在整组坐标里的最小角（vox 坐标，Z 向上）
 * @property {boolean} rotated
 */

/** @param {ArrayBuffer} buffer */
export function parseVox(buffer) {
  const dv = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  const str = (o, n) => String.fromCharCode(...u8.subarray(o, o + n));
  if (buffer.byteLength < 20 || str(0, 4) !== 'VOX ') throw new Error('不是 MagicaVoxel 文件（文件头不是 "VOX "）');
  const version = dv.getInt32(4, true);
  if (str(8, 4) !== 'MAIN') throw new Error('缺少 MAIN 块');

  const sizes = [],
    data = [];
  const trn = new Map(),
    grp = new Map(),
    shp = new Map();
  let palette = null;
  const dec = new TextDecoder();
  const readString = (o) => {
    const n = dv.getInt32(o, true);
    return [dec.decode(u8.subarray(o + 4, o + 4 + n)), o + 4 + n];
  };
  const readDict = (o) => {
    const n = dv.getInt32(o, true);
    o += 4;
    const d = {};
    for (let i = 0; i < n; i++) {
      let k, v;
      [k, o] = readString(o);
      [v, o] = readString(o);
      d[k] = v;
    }
    return [d, o];
  };

  let p = 20 + dv.getInt32(12, true);
  while (p + 12 <= buffer.byteLength) {
    const id = str(p, 4);
    const len = dv.getInt32(p + 4, true);
    const o = p + 12;
    if (id === 'SIZE') sizes.push([dv.getInt32(o, true), dv.getInt32(o + 4, true), dv.getInt32(o + 8, true)]);
    else if (id === 'XYZI') {
      const n = dv.getInt32(o, true);
      data.push(u8.slice(o + 4, o + 4 + n * 4));
    } else if (id === 'RGBA') palette = u8.slice(o, o + 1024);
    else if (id === 'nTRN') {
      const nid = dv.getInt32(o, true);
      let [attr, q] = readDict(o + 4);
      const child = dv.getInt32(q, true);
      const frames = dv.getInt32(q + 12, true);
      q += 16;
      let frame = {};
      if (frames > 0) [frame] = readDict(q);
      trn.set(nid, { name: attr._name || '', hidden: attr._hidden === '1', child, t: frame._t, r: frame._r });
    } else if (id === 'nGRP') {
      const nid = dv.getInt32(o, true);
      const [, q] = readDict(o + 4);
      const n = dv.getInt32(q, true);
      const kids = [];
      for (let i = 0; i < n; i++) kids.push(dv.getInt32(q + 4 + i * 4, true));
      grp.set(nid, kids);
    } else if (id === 'nSHP') {
      const nid = dv.getInt32(o, true);
      const [, q] = readDict(o + 4);
      shp.set(nid, dv.getInt32(q + 4, true)); // 第一个模型
    }
    p = o + len + dv.getInt32(p + 8, true);
  }
  if (!sizes.length || sizes.length !== data.length) throw new Error('SIZE/XYZI 块数量不匹配');

  /** @type {VoxModel[]} */
  const models = [];
  const place = (modelId, name, t, rotated, hidden) => {
    const size = sizes[modelId];
    models.push({
      name,
      size,
      xyzi: data[modelId],
      rotated,
      hidden,
      min: [t[0] - Math.floor(size[0] / 2), t[1] - Math.floor(size[1] / 2), t[2] - Math.floor(size[2] / 2)],
    });
  };

  if (trn.has(0)) {
    const walk = (nid, acc, name, rotated, hidden) => {
      if (trn.has(nid)) {
        const n = trn.get(nid);
        const t = n.t ? n.t.split(/\s+/).map(Number) : [0, 0, 0];
        const rot = Boolean(n.r && n.r !== '4'); // 4 = 单位矩阵
        walk(
          n.child,
          [acc[0] + t[0], acc[1] + t[1], acc[2] + t[2]],
          n.name || name,
          rotated || rot,
          hidden || n.hidden,
        );
      } else if (grp.has(nid)) {
        for (const c of grp.get(nid)) walk(c, acc, name, rotated, hidden);
      } else if (shp.has(nid)) {
        place(shp.get(nid), name, acc, rotated, hidden);
      }
    };
    walk(0, [0, 0, 0], '', false, false);
  } else {
    // 没有场景图：单模型，底面中心在原点
    sizes.forEach((s, i) => place(i, `model${i}`, [0, 0, Math.floor(s[2] / 2)], false, false));
  }
  return { version, models, palette };
}

/**
 * 把可见模型合并成一个体积，原点 = 整组包围盒的底面中心（规范要求）。
 * 名字以 "_" 开头的模型（例如模板里的 _guide）和隐藏模型会被忽略。
 * @returns {{W:number, D:number, H:number, voxels:Uint8Array, count:number, models:string[]}}
 *   voxels 下标 = (z * D + y) * W + x（vox 坐标，Z 向上）
 */
export function mergeModels(parsed) {
  const used = parsed.models.filter((m) => !m.hidden && !m.name.startsWith('_'));
  if (!used.length) throw new Error('没有可用的模型（全部隐藏或以 _ 开头）');
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (const m of used) {
    const d = m.xyzi;
    for (let i = 0; i < d.length; i += 4) {
      const x = m.min[0] + d[i],
        y = m.min[1] + d[i + 1],
        z = m.min[2] + d[i + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
  }
  if (x0 === Infinity) throw new Error('模型里没有体素');
  const W = x1 - x0 + 1,
    D = y1 - y0 + 1,
    H = z1 - z0 + 1;
  const voxels = new Uint8Array(W * D * H);
  let count = 0;
  for (const m of used) {
    const d = m.xyzi;
    for (let i = 0; i < d.length; i += 4) {
      const x = m.min[0] + d[i] - x0,
        y = m.min[1] + d[i + 1] - y0,
        z = m.min[2] + d[i + 2] - z0;
      const k = (z * D + y) * W + x;
      if (!voxels[k]) count++;
      voxels[k] = d[i + 3];
    }
  }
  return { W, D, H, voxels, count, models: used.map((m) => m.name) };
}
