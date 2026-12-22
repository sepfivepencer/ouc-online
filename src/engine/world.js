// 体素世界：按 32×32 的区块（chunk）分列存储，每列高度按需增长。
// 方块值 = 调色板编号（Uint8，0 = 空气）。y=0 是地面层，世界不含 y<0。

export class Chunk {
  /** @param {number} cx @param {number} cz @param {number} size */
  constructor(cx, cz, size) {
    this.cx = cx;
    this.cz = cz;
    this.size = size;
    this.height = 0;
    this.data = new Uint8Array(0);
    this.version = 0;
  }
  ensureHeight(h) {
    if (h <= this.height) return;
    const nh = Math.ceil(h / 16) * 16;
    const next = new Uint8Array(this.size * this.size * nh);
    next.set(this.data);
    this.data = next;
    this.height = nh;
  }
  /** 局部坐标 */
  get(x, y, z) {
    if (y < 0 || y >= this.height) return 0;
    return this.data[(y * this.size + z) * this.size + x];
  }
  set(x, y, z, v) {
    if (y < 0) return;
    if (y >= this.height) {
      if (!v) return;
      this.ensureHeight(y + 1);
    }
    this.data[(y * this.size + z) * this.size + x] = v;
    this.version++;
  }
  /** 实际用到的最高层 + 1（网格生成用） */
  topY() {
    const layer = this.size * this.size;
    for (let y = this.height - 1; y >= 0; y--) {
      const row = this.data.subarray(y * layer, (y + 1) * layer);
      for (let i = 0; i < layer; i++) if (row[i]) return y + 1;
    }
    return 0;
  }
}

export class World {
  constructor(chunkSize = 32) {
    this.chunkSize = chunkSize;
    /** @type {Map<string, Chunk>} */
    this.chunks = new Map();
    this._last = null;
  }
  static key(cx, cz) {
    return `${cx},${cz}`;
  }
  chunkAt(cx, cz, create = false) {
    const l = this._last;
    if (l && l.cx === cx && l.cz === cz) return l;
    const k = World.key(cx, cz);
    let c = this.chunks.get(k);
    if (!c && create) {
      c = new Chunk(cx, cz, this.chunkSize);
      this.chunks.set(k, c);
    }
    if (c) this._last = c;
    return c || null;
  }
  get(x, y, z) {
    const s = this.chunkSize;
    const cx = Math.floor(x / s),
      cz = Math.floor(z / s);
    const c = this.chunkAt(cx, cz);
    return c ? c.get(x - cx * s, y, z - cz * s) : 0;
  }
  set(x, y, z, v) {
    const s = this.chunkSize;
    const cx = Math.floor(x / s),
      cz = Math.floor(z / s);
    const c = this.chunkAt(cx, cz, Boolean(v));
    if (c) c.set(x - cx * s, y, z - cz * s, v);
  }
  /** 某一列最高的非空方块 y；没有返回 -1 */
  surfaceY(x, z) {
    const s = this.chunkSize;
    const cx = Math.floor(x / s),
      cz = Math.floor(z / s);
    const c = this.chunkAt(cx, cz);
    if (!c) return -1;
    const lx = x - cx * s,
      lz = z - cz * s;
    for (let y = c.height - 1; y >= 0; y--) if (c.get(lx, y, lz)) return y;
    return -1;
  }
  /** 把 [y0, y1] 之间的一列清空 */
  clearColumn(x, z, y0 = 1, y1 = Infinity) {
    const s = this.chunkSize;
    const cx = Math.floor(x / s),
      cz = Math.floor(z / s);
    const c = this.chunkAt(cx, cz);
    if (!c) return;
    const lx = x - cx * s,
      lz = z - cz * s;
    for (let y = Math.max(0, y0); y < Math.min(c.height, y1 + 1); y++) c.set(lx, y, lz, 0);
  }
}
