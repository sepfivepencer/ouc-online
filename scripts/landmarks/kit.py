"""地标建模工具：按平面轮廓（米）立墙、开窗、盖屋顶，最后写成 .vox 和 manifest 记录。

模型坐标：X = 东，Y = 北，Z = 上，1 格 = 1 米，z = 0 是地面层。
轮廓可以直接取自 data/schools/<id>/campus.json（OSM），所以位置和占地跟地图一致。
"""
import json, math, os
import numpy as np
from palette import build_palette, type_of
from voxio import write_vox

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.normpath(os.path.join(HERE, '..', '..', 'data'))
EARTH = 6378137 * math.pi / 180
OPAQUE = np.array([type_of(c) not in (None, 'glass', 'water') for c in range(256)])


def noise(*k):
    """稳定的 0-1 伪随机数（同样的输入总得到同样的结果）"""
    h = 2166136261
    for v in k:
        h = ((h ^ (int(v) & 0xffffffff)) * 16777619) & 0xffffffff
        h ^= h >> 13
    return (h & 0xffffff) / 0x1000000


# ---------------------------------------------------------------- 平面轮廓

def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def rotate(poly, deg):
    """俯视逆时针旋转（Y 向北）"""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [(x * c - y * s, x * s + y * c) for x, y in poly]


class Campus:
    """读取 campus.json；OSM 本地坐标 (x 东, z 南) -> 模型坐标 (x 东, y 北)"""
    def __init__(self, school):
        self.school = school
        with open(f'{DATA}/schools/{school}/campus.json', encoding='utf-8') as f:
            d = json.load(f)
        self.origin = d['origin']
        self.buildings = {b['id']: b for b in d['buildings']}

    def poly(self, osm_id, heading=0):
        """建筑轮廓。heading 不为 0 时转到建筑自己的坐标系（墙和格子对齐），放置时再转回去。"""
        return rotate([(x, -z) for x, z in self.buildings[osm_id]['footprint']], heading)

    def holes(self, osm_id, heading=0):
        return [rotate([(x, -z) for x, z in h], heading) for h in self.buildings[osm_id].get('holes', [])]

    def latlon(self, x, y):
        k = math.cos(math.radians(self.origin['lat']))
        return self.origin['lat'] + y / EARTH, self.origin['lon'] + x / (EARTH * k)


class Plan:
    """一块平面：格子掩码 + 到各条边的距离和沿边的位置（画立面用）"""
    def __init__(self, scene, poly, holes=()):
        self.poly = poly
        rings = [poly, *holes]
        X, Y = scene.cx, scene.cy
        inside = np.zeros(X.shape, bool)
        edges = []
        for ring in rings:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                if abs(x1 - x2) + abs(y1 - y2) < 1e-6:
                    continue
                edges.append((x1, y1, x2, y2))
                if y1 != y2:
                    cross = ((y1 > Y) != (y2 > Y)) & (X < (x2 - x1) * (Y - y1) / (y2 - y1) + x1)
                    inside ^= cross
        self.mask = inside
        best = np.full(X.shape, 1e9)
        self.edge = np.zeros(X.shape, int)
        self.t = np.zeros(X.shape)
        self.edges = []
        for k, (x1, y1, x2, y2) in enumerate(edges):
            L = math.hypot(x2 - x1, y2 - y1)
            ux, uy = (x2 - x1) / L, (y2 - y1) / L
            t = np.clip((X - x1) * ux + (Y - y1) * uy, 0, L)
            d = np.hypot(X - x1 - t * ux, Y - y1 - t * uy)
            m = d < best - 1e-9
            best[m] = d[m]; self.edge[m] = k; self.t[m] = t[m]
            # 外法线：在边中点两侧各试一个点
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2
            nx, ny = uy, -ux
            if point_in(rings, mx + nx * 0.2, my + ny * 0.2):
                nx, ny = -nx, -ny
            self.edges.append(dict(L=L, n=(nx, ny), a=(x1, y1), b=(x2, y2)))
        self.dist = np.where(inside, best, -best)
        pad = np.pad(inside, 1)
        self.wall = inside & ~(pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:])
        pw = np.pad(self.wall, 1)
        near = pw[:-2, 1:-1] | pw[2:, 1:-1] | pw[1:-1, :-2] | pw[1:-1, 2:]
        self.lining = inside & ~self.wall & near


def point_in(rings, x, y):
    c = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
    return c


# ---------------------------------------------------------------- 场景

class Scene:
    """体素画布，覆盖 [x0, x1) × [y0, y1) × [0, h)（模型坐标，米）"""
    def __init__(self, x0, y0, x1, y1, h):
        self.x0, self.y0 = math.floor(x0), math.floor(y0)
        self.V = np.zeros((math.ceil(x1) - self.x0, math.ceil(y1) - self.y0, h), np.uint8)
        gx = np.arange(self.V.shape[0]) + self.x0 + 0.5
        gy = np.arange(self.V.shape[1]) + self.y0 + 0.5
        self.cx, self.cy = np.meshgrid(gx, gy, indexing='ij')

    @classmethod
    def around(cls, polys, h, margin=6):
        xs = [p[0] for q in polys for p in q]; ys = [p[1] for q in polys for p in q]
        return cls(min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin, h)

    def plan(self, poly, holes=()):
        return Plan(self, poly, holes)

    def put(self, x, y, z, c):
        i, j = math.floor(x) - self.x0, math.floor(y) - self.y0
        if 0 <= i < self.V.shape[0] and 0 <= j < self.V.shape[1] and 0 <= z < self.V.shape[2]:
            self.V[i, j, z] = c

    def get(self, x, y, z):
        return self.V[math.floor(x) - self.x0, math.floor(y) - self.y0, z]

    def box(self, x0, x1, y0, y1, z0, z1, c):
        """填充 [x0, x1) × [y0, y1) × [z0, z1)。c 可以是编号，也可以是 f(x, y, z)（返回 None 表示不动）。"""
        i0, i1, j0, j1 = (round(v) for v in (x0 - self.x0, x1 - self.x0, y0 - self.y0, y1 - self.y0))
        if not callable(c):
            self.V[max(i0, 0):max(i1, 0), max(j0, 0):max(j1, 0), max(z0, 0):max(z1, 0)] = c
            return
        for i in range(max(i0, 0), min(i1, self.V.shape[0])):
            for j in range(max(j0, 0), min(j1, self.V.shape[1])):
                for z in range(max(z0, 0), min(z1, self.V.shape[2])):
                    v = c(i + self.x0, j + self.y0, z)
                    if v is not None:
                        self.V[i, j, z] = v

    def fill(self, mask, z0, z1, c):
        self.V[mask, z0:z1] = c

    def cells(self, mask):
        for i, j in zip(*mask.nonzero()):
            yield i, j

    def walls(self, plan, z0, z1, style, lining=None, keep=None):
        """沿轮廓立一圈墙。style(t, L, h, edge, x, y) 返回编号；h 是离 z0 的格数。
        lining：墙内侧再衬一层暗色，窗户看进去不会穿帮。"""
        for i, j in self.cells(plan.wall):
            if keep is not None and not keep(plan.edge[i, j]):
                continue
            e = plan.edges[plan.edge[i, j]]
            t = plan.t[i, j]
            for z in range(z0, z1):
                v = style(t, e['L'], z - z0, e, i + self.x0, j + self.y0)
                if v is not None:
                    self.V[i, j, z] = v
        if lining is not None:
            # 只衬在玻璃和洞口后面：实墙后面不需要，远景降采样时也不会把墙面压暗
            H = z1 - 2                                         # 留出女儿墙，免得从屋面上看见
            for i, j in self.cells(plan.lining):
                need = np.zeros(H - z0, bool)
                for a, b in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)):
                    if plan.wall[a, b]:
                        need |= ~OPAQUE[self.V[a, b, z0:H]]
                col = self.V[i, j, z0:H]
                col[need & (col == 0)] = lining

    def slope(self, plan, z, tile, run, rise, deck=None, rim=None):
        """从墙边往里收的坡屋顶。run 米内升高 rise 米，再往里是平屋面 deck；rim 是坡顶的压边。
        run 很大时就是普通四坡顶。"""
        for i, j in self.cells(plan.mask):
            d = plan.dist[i, j]
            if d < run:
                hh = max(0, math.floor(d * rise / run + 0.35))
                lo = max(0, math.floor((d - 1) * rise / run + 0.35))
                for k in range(min(lo, hh), hh + 1):
                    self.V[i, j, z + k] = tile
                if deck is not None and d >= run - 1:
                    self.V[i, j, z:z + math.floor(rise) + 1] = tile
                    if rim is not None:
                        self.V[i, j, z + math.floor(rise)] = rim
            elif deck is not None:
                self.V[i, j, z] = deck

    # ------------------------------------------------------------ 输出
    def bbox(self):
        nz = self.V.nonzero()
        return [(int(a.min()), int(a.max()) + 1) for a in nz]


def hollow(V):
    """去掉六面都被不透明方块包住、永远看不见的方块，减小文件"""
    op = np.pad(OPAQUE[V], 1)
    op[:, :, 0] = True  # 地面以下看不见
    hidden = op[2:, 1:-1, 1:-1] & op[:-2, 1:-1, 1:-1] & op[1:-1, 2:, 1:-1] & op[1:-1, :-2, 1:-1] & op[1:-1, 1:-1, 2:] & op[1:-1, 1:-1, :-2]
    hidden[:, :, 0] = False
    out = V.copy()
    out[hidden & op[1:-1, 1:-1, 1:-1]] = 0
    return out


MODEL_MAX = 256


def save(campus, scene, lid, name, heading=0, osm_id=None, clear=None, materials=None):
    """裁掉空白，写 data/landmarks/<学校>/<lid>.vox，返回 manifest 记录。
    scene 用的是绕学校原点转了 heading 的坐标系，这里把包围盒中心转回去求经纬度。"""
    (x0, x1), (y0, y1), (z0, z1) = scene.bbox()
    assert z0 == 0, f'{lid}: 最底层必须是地面层'
    V = hollow(scene.V[x0:x1, y0:y1, :z1])
    W, D, H = V.shape
    models = []
    for a in range(0, W, MODEL_MAX):
        for b in range(0, D, MODEL_MAX):
            P = V[a:a + MODEL_MAX, b:b + MODEL_MAX]
            sx, sy, sz = P.shape
            models.append((f'{lid}' if W <= MODEL_MAX and D <= MODEL_MAX else f'{lid}-{len(models)}', P,
                           (a + sx // 2 - W // 2, b + sy // 2 - D // 2, sz // 2)))
    path = f'{DATA}/landmarks/{campus.school}/{lid}.vox'
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write_vox(path, models, build_palette(), materials)
    size = os.path.getsize(path)
    assert size <= 1024 * 1024, f'{path} 超过 1 MB（{size // 1024} KB）'
    mx, my = scene.x0 + (x0 + x1) / 2, scene.y0 + (y0 + y1) / 2
    wx, wy = rotate([(mx, my)], -heading)[0]
    lat, lon = campus.latlon(wx, wy)
    print(f'{lid:24s} {W:3d}×{D:3d}×{H:2d}  {int((V > 0).sum()):6d} 块  {size // 1024:4d} KB')
    entry = dict(id=lid, name=name, file=f'{lid}.vox', lat=round(lat, 7), lon=round(lon, 7), heading=round(heading % 360, 2))
    if osm_id:
        entry['osmId'] = osm_id
    if clear is not None:
        entry['clearOverlap'] = clear
    return entry


def write_manifest(school, osm, entries, spawn=None):
    m = dict(schoolId=school, osm=osm, **({'spawn': spawn} if spawn else {}), landmarks=entries)
    with open(f'{DATA}/landmarks/{school}/manifest.json', 'w', encoding='utf-8') as f:
        json.dump(m, f, ensure_ascii=False, indent=2)
        f.write('\n')
