"""中国海洋大学（西海岸校区）的特色建筑。

外观依据学校新闻网的实拍照片和公开报道；占地轮廓取自 OSM。
工程楼、材料楼、食工楼、体育教学中心在 OSM 里还没有，平面和位置是对着卫星影像量的（误差几米），用 Trace 换算。
"""
import math
from palette import idx, named as C
from kit import Campus, Scene, noise, rect, rotate, save

SCHOOL, OSM = 'ouc-west', 'relation/15505849'
SPAWN = dict(lat=35.7730803, lon=120.0289014, facing=277.65)  # 图书馆东侧广场，正对大台阶
FLOOR = 4  # 层高（格）


class Trace:
    """卫星影像上量的平面图。图上坐标 (u 向东, v 向南)，单位米；(u0, v0) 对应学校坐标 (x 东, z 南)。
    影像里的屋顶会往西偏一点（每高 1 米约 0.2 米），lean 把它挪回来。"""
    def __init__(self, heading, u0, v0, x, z, lean=4):
        cx, cy = rotate([(x, -z)], heading)[0]
        self.dx, self.dy = round(cx - u0 + lean), round(cy + v0)

    def pts(self, *uv):
        return [(self.dx + u, self.dy - v) for u, v in uv]

    def rect(self, u0, v0, u1, v1):
        return rect(self.dx + u0, self.dy - v1, self.dx + u1, self.dy - v0)

    def span(self, u0, u1, v0, v1):
        """换算成 (x0, x1, y0, y1)"""
        return self.dx + u0, self.dx + u1, self.dy - v1, self.dy - v0

    def box(self, s, u0, u1, v0, v1, z0, z1, c):
        s.box(self.dx + u0, self.dx + u1, self.dy - v1, self.dy - v0, z0, z1, c)

    def scene(self, u0, v0, u1, v1, h):
        return Scene(self.dx + u0, self.dy - v1, self.dx + u1, self.dy - v0, h)


def pane(x, y, z, lit=0.3):
    """窗户：一部分夜里会亮"""
    return C('window_dark') if noise(x, y, z, 7) < lit else C('glass_dark')


# ================================================================ 学习综合体（图书馆）

def learning_complex(cp):
    """灰色石材、竖向线条；中央主楼 8 层，东西两面都是层层内收的门框；南北两翼悬挑在裙房上；
    中庭里吊着木色的船形阅览空间“创想之舟”。"""
    H = 7.65
    osm = 'way/1412220104'
    foot = cp.poly(osm, H)
    ox, oy = min(p[0] for p in foot), min(p[1] for p in foot)
    ox, oy = round(ox), round(oy)
    W, D = 118, 210                       # 东西、南北（米）
    s = Scene(ox - 16, oy - 2, ox + W + 18, oy + D + 2, 52)
    G, GD, GL = C('granite_grey'), C('granite_grey_dk'), idx('stone', 3)
    DK, BZ = C('shade'), C('bronze')
    bx = lambda x0, x1, y0, y1, z0, z1, c: s.box(ox + x0, ox + x1, oy + y0, oy + y1, z0, z1, c)

    CX0, CX1, CY0, CY1 = 4, 109, 60, 144          # 中央主楼
    MID = (CY0 + CY1) / 2
    TOP, DECK = 46, 13

    # ---- 裙房：下部细窗、中间一条横向暗缝、上部实墙
    def podium(x0, x1, y0, y1):
        p = s.plan(rect(ox + x0, oy + y0, ox + x1, oy + y1))
        s.fill(p.mask, 0, 1, idx('paving', 3))
        def st(t, L, h, e, x, y):
            z = h + 1
            if z <= 6: return DK if 2 <= z <= 5 and int(t) % 4 == 2 and 3 < t < L - 3 else G
            if z == 7: return GL
            if z in (8, 9): return pane(x, y, z) if int(t) % 8 else GD
            return G if z < DECK - 1 else GL
        s.walls(p, 1, DECK, st, lining=DK)
        s.fill(p.mask & (p.dist > 1), DECK - 1, DECK, idx('paving', 1))
    podium(0, 109, 0, D)

    # ---- 竖向线条的悬挑体量
    def finned(x0, x1, y0, y1, z0, z1, plain):
        """plain(edge) -> 'fins' 或 'plain'"""
        p = s.plan(rect(ox + x0, oy + y0, ox + x1, oy + y1))
        s.fill(p.mask, z0, z0 + 1, GD)
        def st(t, L, h, e, x, y):
            edge = min(t, L - t)
            if plain(e) == 'fins':
                if edge < 2 or h == 0: return G
                return G if int(t) % 2 == 0 else (GD if h >= z1 - z0 - 2 else None)
            if h % 5 in (2, 3) and int(t) % 6 in (1, 3) and 6 < t < L * 0.45: return pane(x, y, h)
            return G if h % 5 else GL
        s.walls(p, z0, z1, st)
        # 竖肋之间凹进去的深色长窗
        for i, j in s.cells(p.lining):
            col = s.V[i, j, z0 + 1:z1 - 2]
            col[col == 0] = C('window_dark') if noise(i, j, 3) < 0.25 else C('glass_dark')
        p2 = s.plan(rect(ox + x0 + 2, oy + y0 + 2, ox + x1 - 2, oy + y1 - 2))
        s.walls(p2, z0 + 1, z1 - 1, lambda *a: DK)
        s.fill(p.mask & (p.dist > 1), z1 - 2, z1 - 1, idx('wall', 10))
        return p

    for side, wing, block in ((1, (0, 30), (7, 44)), (-1, (180, D), (166, 203))):
        # 南翼、北翼：长条体量往东挑出裙房；西端压着更高的方块，正对西广场
        y0, y1 = wing
        s.walls(s.plan(rect(ox + 40, oy + y0 + 3, ox + W - 12, oy + y1 - 3)), DECK, DECK + 3, lambda *a: DK)
        finned(0, W, y0, y1, DECK + 2, 28, lambda e: 'plain' if e['n'][1] * side > 0.5 else 'fins')
        y0, y1 = block
        s.box(ox, ox + 38, oy + y0, oy + y1, DECK, 35, 0)
        s.walls(s.plan(rect(ox + 3, oy + y0 + 3, ox + 35, oy + y1 - 3)), DECK, DECK + 3, lambda *a: DK)
        finned(0, 38, y0, y1, DECK + 2, 35, lambda e: 'plain' if e['n'][1] * side > 0.5 else 'fins')
        for k in range(3):                             # 屋顶设备
            bx(48 + k * 22, 58 + k * 22, wing[0] + 10, wing[1] - 10, 27, 29, idx('wall', 6))
        bx(12, 26, y0 + 12, y1 - 12, 34, 36, idx('wall', 6))
        # 两翼和主楼之间：低屋面上一条条采光天窗
        g0, g1 = (45, CY0 - 1) if side > 0 else (CY1 + 1, 165)
        bx(6, 104, g0, g1, DECK - 1, DECK + 1, lambda x, y, z: (C('roof_blue') if (x - ox) % 7 < 3 else idx('wall', 8)) if z == DECK - 1 or (x - ox) % 7 < 3 else None)

    # ---- 中央主楼
    base = s.plan(rect(ox + CX0 + 3, oy + CY0 + 3, ox + CX1 - 3, oy + CY1 - 3))
    s.walls(base, 1, 16, lambda t, L, h, e, x, y: DK if h > 12 else G)
    finned(CX0, CX1, CY0, CY1, 15, TOP, lambda e: 'fins')
    # 东、西两面的门框：从外到里依次内收
    for side in (1, -1):
        X = (lambda d: CX1 - 1 - d) if side > 0 else (lambda d: CX0 + d)
        for yy in range(CY0, CY1):
            a = abs(yy + 0.5 - MID)
            if a > 25: continue
            for z in range(7, TOP):
                for d in range(0, 14):                 # 先把这一片掏空
                    s.put(ox + X(d), oy + yy, z, 0)
                if a > 22.5 or z >= TOP - 5: depth, c = 0, G
                elif a > 20.5 or z >= TOP - 6: depth, c = 5, C('glass_dark')
                elif a > 14 or z >= TOP - 9: depth, c = 0, G
                elif a > 11.5 or z >= TOP - 11: depth, c = 2, GL
                elif a > 9 or z >= TOP - 13: depth, c = 4, G
                elif a > 6.5 or z >= TOP - 15: depth, c = 6, GL
                else:
                    depth, c = 9, (BZ if z % 5 == 0 or int(yy) % 4 == 0 else C('glass_mid'))
                    if z < 11: c = None if a < 4 else C('glass_mid')   # 入口敞开
                if c is not None:
                    s.put(ox + X(depth), oy + yy, z, c)
                for d in range(0, depth):              # 门框侧壁和顶
                    if d % 2 == 0 and a > 6.5 and z < 9: s.put(ox + X(d), oy + yy, z, 0)
                if 6.5 < a <= 22.5 and c is not None and depth < 9:
                    s.put(ox + X(depth + 1), oy + yy, z, c)
        for d in range(1, 15):                         # 补回屋面
            for yy in range(math.floor(MID - 25), math.ceil(MID + 25)):
                s.put(ox + X(d), oy + yy, TOP - 2, idx('wall', 10))
        # 压住门框与外侧竖肋交界的侧面
        for a0 in (-23, 22):
            for d in range(0, 7):
                bx(*sorted((X(d), X(d) + 1)), MID + a0 - 0.5, MID + a0 + 0.5, 7, TOP - 5, G)
        # 入口平台和大台阶（每级 1 格，可以走上去）
        for k in range(8):
            z = 6 - k
            if z < 0: break
            f, w = (CX1 + 1, 1) if side > 0 else (CX0 - 5, -1)
            a, b = f + w * (k * 2), f + w * (k * 2 + 2)
            bx(min(a, b), max(a, b), MID - 20, MID + 20, 0, z + 1, idx('paving', 3) if k % 2 else idx('paving', 1))
        fx0, fx1 = (CX1 - 15, CX1 + 1) if side > 0 else (CX0 - 5, CX0 + 15)
        bx(fx0, fx1, MID - 20, MID + 20, 1, 7, G)
        bx(fx0, fx1, MID - 20, MID + 20, 6, 7, idx('paving', 3))
        # 平台上方的裙房挖开，露出入口
        bx(*((CX1 - 7, CX1 + 1) if side > 0 else (CX0 - 4, CX0 + 2)), MID - 20, MID + 20, 7, 14, 0)

    # ---- 中庭：木色格栅环廊 + 玻璃天窗 + 船
    AX0, AX1, AY0, AY1 = 26, 81, MID - 18, MID + 18
    bx(CX0 + 10, CX1 - 10, MID - 18, MID + 18, 6, 7, idx('stone', 3))
    def ring(x, y, z):
        k = (z - 7) % 5
        if k == 0: return idx('stone', 1)
        if k == 1: return idx('stone', 3)
        return C('timber') if (x + y) % 3 == 0 else idx('window_lit', 1) if noise(x, y, z) < 0.6 else C('timber_dk')
    ringp = s.plan(rect(ox + AX0, oy + AY0, ox + AX1, oy + AY1))
    s.walls(ringp, 7, TOP - 2, lambda t, L, h, e, x, y: ring(x, y, h + 7) if h > 5 or abs(y - oy - MID) > 5 or abs(e['n'][0]) < 0.5 else None)
    for side in (0, 1):                                # 入口到中庭的通道
        x0, x1 = (CX0 + 9, AX0 + 1) if side == 0 else (AX1 - 1, CX1 - 9)
        bx(x0, x1, MID - 6, MID + 6, 6, 7, idx('stone', 3))
        bx(x0, x1, MID - 6, MID - 5, 7, 13, G); bx(x0, x1, MID + 5, MID + 6, 7, 13, G)
        bx(x0, x1, MID - 5, MID + 5, 7, 12, 0); bx(x0, x1, MID - 6, MID + 6, 12, 13, GL)
    bx(AX0 + 1, AX1 - 1, AY0 + 1, AY1 - 1, 7, TOP + 2, 0)
    bx(AX0, AX1, AY0, AY1, TOP - 2, TOP, lambda x, y, z: None if z == TOP - 2 else C('roof_white') if (x - y) % 6 == 0 or (x + y) % 6 == 0 else C('glass_mid'))
    # 船：东西向，尖头朝西；长 37、宽 17、高 14，甲板和天窗平齐，6、7 层有连廊接过去
    bxm, bym, keel = 57.5, MID - 0.5, 29
    deck = TOP - 2
    for ix in range(-19, 19):
        u = (ix + 0.5) / 19
        half = 8.8 * (1 - abs(u) ** (1.7 if u < 0 else 2.8))
        low = keel + 5 * max(0, abs(u) - 0.4) ** 1.3 * 2
        for iy in range(-9, 9):
            v = abs(iy + 0.5)
            if v > half + 0.3: continue
            bottom = low + 9 * (v / max(half, 0.6)) ** 2.6
            for z in range(math.floor(bottom), deck):
                if z - bottom < 1.6 or v > half - 1:              # 一圈圈木条
                    s.put(ox + bxm + ix, oy + bym + iy, z, C('timber') if z % 2 else C('timber_dk'))
            s.put(ox + bxm + ix, oy + bym + iy, deck, C('roof_white'))
            s.put(ox + bxm + ix, oy + bym + iy, deck + 1, C('roof_white'))
    for yy0, yy1 in ((AY0 + 1, MID - 8), (MID + 8, AY1 - 1)):
        for z in (32, 37):
            bx(bxm - 1, bxm + 2, yy0, yy1, z, z + 1, idx('stone', 3))
    for x0, y0 in ((12, 66), (12, 128), (90, 66), (90, 128)):       # 屋顶机房
        bx(x0, x0 + 10, y0, y0 + 10, TOP - 1, TOP + 1, idx('wall', 6))
    return save(cp, s, 'learning-complex', '学习综合体（图书馆）', heading=H, osm_id=osm)


# ================================================================ 院系楼：黄墙红顶、粉色花岗岩拱廊

def classic(s, poly, holes=(), floors=5, z_top=None, pink=None, plain=None, dormer='flat', deck=True):
    """院系楼的标准做法：首层粉色花岗岩拱廊，2-4 层成组竖窗，顶层横窗，红瓦折坡顶带老虎窗。
    pink(edge)：整面用粉色石材；plain(edge)：不开拱廊的面。"""
    p = s.plan(poly, holes)
    Y, YL, P, PL, BZ = C('granite_yellow'), C('granite_cream'), C('granite_pink'), C('granite_pink_lt'), C('bronze')
    top = z_top or 1 + 5 + (floors - 1) * FLOOR
    s.fill(p.mask, 0, 1, idx('paving', 1))

    def st(t, L, h, e, x, y):
        edge = min(t, L - t)
        n = max(1, round((L - 4) / 8))                   # 一个开间约 8 米
        u = (t - 2) / ((L - 4) / n) if L > 8 else 0.5
        f = (u - math.floor(u)) * (L - 4) / n if L > 8 else 4
        bay = (L - 4) / n if L > 8 else L
        isp = pink and pink(e)
        if h < 5:                                        # 首层拱廊
            if h == 4: return PL
            if edge < 1.2: return P
            a = (t - 1) % 4
            if plain and plain(e): return pane(x, y, h) if h in (1, 2) and 1 <= a < 3 else P
            if 1 <= a < 4 and h < 3: return None
            if 2 <= a < 3 and h == 3: return None
            return P
        if h == top - 2: return YL                       # 檐口
        k, r = (h - 5) // FLOOR, (h - 5) % FLOOR
        wall = P if isp else Y
        if edge < 1.2: return wall
        mid = abs(f - bay / 2)
        if k == floors - 2:                              # 顶层：一条横向深色窗
            if r == 0: return YL if not isp else PL
            return (BZ if int(t) % 3 == 0 else pane(x, y, h)) if mid < 2.6 and r in (1, 2) else wall
        if mid < 2.1 and r > 0: return pane(x, y, h) if int(x + y) % 2 or r != 3 else BZ
        return wall
    s.walls(p, 1, top, st, lining=C('shade'))
    # 拱廊背后的墙
    for i, j in s.cells(p.lining):
        s.V[i, j, 1:5] = [C('window_dark') if noise(i, j, z) < 0.3 else C('shade') for z in range(4)]
    s.fill(p.wall, top - 1, top, YL)
    mansard(s, p, top, dormer)
    return p, top


def mansard(s, p, z, dormer='flat', rise=4, run=3, tile='tile_ouc'):
    """折坡红瓦顶：外侧陡坡，里面是压了米色女儿墙的平屋面"""
    T, TD, YL = C(tile), C(tile + '_dk'), C('granite_cream')
    s.slope(p, z, T, run, rise, deck=idx('wall', 6), rim=YL)
    for i, j in s.cells(p.mask & (p.dist < run)):
        e = p.edges[p.edge[i, j]]
        t, L, d = p.t[i, j], e['L'], p.dist[i, j]
        if L < 12 or min(t, L - t) < 4: continue
        n = max(1, round((L - 4) / 8)); w = (L - 4) / n
        off = abs((t - 2) % w - w / 2)
        if off < 1.6 and d < 2:                          # 老虎窗
            if d < 1:
                s.V[i, j, z] = T
                s.V[i, j, z + 1] = C('window_dark') if off < 1.1 else YL
                if dormer != 'arch' or off < 1.1: s.V[i, j, z + 2] = YL if dormer == 'flat' else TD
            else:
                s.V[i, j, z + 2] = YL if dormer == 'flat' else TD


def tower(s, x0, x1, y0, y1, top, name_z=None, rise=8, faces=((0, -1),)):
    """入口塔楼：粉色石材，通高深色玻璃，大拱门，陡红瓦顶带半圆窗，金色楼名（不写字）"""
    p = s.plan(rect(x0, y0, x1, y1))
    P, PL, BZ = C('granite_pink'), C('granite_pink_lt'), C('bronze')
    s.fill(p.mask, 0, 1, idx('paving', 3))
    s.V[p.mask, 1:top] = 0

    def st(t, L, h, e, x, y):
        a = abs(t - L / 2)
        if any(abs(e['n'][0] - fx) + abs(e['n'][1] - fy) < 0.1 for fx, fy in faces):
            if h < 6:
                if a < 3 or (a < 4 and h < 5) and a * a + max(0, h - 2) ** 2 < 16: return None
                return PL if a < 5 else P
            if h == 6: return PL
            if 7 <= h < top - 7: return (BZ if int(a) % 2 == 1 or h % 4 == 2 else pane(x, y, h)) if a < 4 else P
            if h == top - 6 and a < 3: return idx('decor', 0)
            if top - 5 <= h < top - 2: return pane(x, y, h) if a < 5 and int(a * 2) % 3 != 2 else P
        return PL if h == top - 2 else P
    s.walls(p, 1, top, st, lining=C('shade'))
    for i, j in s.cells(p.mask & (p.dist > 1)):
        s.V[i, j, 1:7] = 0
    inner = p.mask & (p.dist > 3) & (p.dist <= 4)
    s.fill(inner, 1, 7, C('window_dark'))
    s.slope(p, top, C('tile_ouc'), 3.5, rise, deck=idx('wall', 6), rim=C('granite_cream'))
    for fx, fy in faces:                                 # 半圆窗
        for i, j in s.cells(p.mask & (p.dist < 3)):
            e = p.edges[p.edge[i, j]]
            if abs(e['n'][0] - fx) + abs(e['n'][1] - fy) > 0.1: continue
            a, d = abs(p.t[i, j] - e['L'] / 2), p.dist[i, j]
            if a < 3 and d < 1:
                s.V[i, j, top + 1] = C('window_dark') if a < 2 else C('granite_cream')
                s.V[i, j, top + 2] = C('window_dark') if a < 1 else C('granite_cream') if a < 2 else C('tile_ouc')
                if a < 1: s.V[i, j, top + 3] = C('tile_ouc_dk')
            elif a < 3 and d < 2:
                s.V[i, j, top + 3] = C('tile_ouc_dk')


def arcade(s, x0, x1, y0, y1, axis='x', gate=None):
    """单层粉色拱廊；gate=(中心, 宽) 处是抬高的大拱门"""
    P, PL = C('granite_pink'), C('granite_pink_lt')
    def f(x, y, z):
        u = (x if axis == 'x' else y)
        if gate and abs(u + 0.5 - gate[0]) < gate[1] / 2 + 2:
            a = abs(u + 0.5 - gate[0])
            if a < gate[1] / 2 and z < 6 and (z < 5 or a < gate[1] / 2 - 1.5): return None
            return PL if z in (6, 8) else P if z < 9 else None
        if z >= 6: return None
        if z == 5: return PL
        k = (u - (x0 if axis == 'x' else y0)) % 5
        if 1 <= k < 4 and z < 4 or k == 2 and z == 4: return None
        return P
    s.box(x0, x1, y0, y1, 1, 9, f)
    s.box(x0, x1, y0, y1, 0, 1, idx('paving', 1))


COLLEGE = 7.5    # 三栋院系楼的朝向


def materials(cp):
    g = Trace(COLLEGE, 130, 75, -830, -70)
    s = g.scene(160, 34, 240, 130, 40)
    classic(s, g.rect(170, 44, 235, 67))                               # 北楼
    classic(s, g.rect(193, 60, 207, 105), plain=lambda e: True)        # 连接体
    _, top = classic(s, g.rect(166, 98, 232, 119))                     # 南楼
    tower(s, *g.span(191, 205, 109, 121), top + 2)
    tower(s, *g.span(195, 209, 42, 54), top + 2, faces=((0, 1),))
    g.box(s, 194, 206, 98, 109, top, top + 2, C('roof_blue'))
    x0, x1, y0, y1 = g.span(168, 172, 66, 99)
    arcade(s, x0, x1, y0, y1, 'y')
    g.box(s, 190, 206, 121, 127, 0, 1, idx('paving', 3))
    return save(cp, s, 'materials-building', '材料楼', heading=COLLEGE)


def food_science(cp):
    g = Trace(COLLEGE, 130, 75, -830, -70)
    s = g.scene(14, 24, 170, 116, 40)
    classic(s, g.pts((21, 43), (49, 43), (49, 31), (115, 31), (115, 54), (41, 54), (41, 94), (21, 94)), dormer='arch')
    classic(s, g.rect(73, 48, 87, 90), dormer='arch', plain=lambda e: True)
    _, top = classic(s, g.rect(41, 83, 111, 103), dormer='arch')
    classic(s, g.rect(118, 49, 139, 99), dormer='arch')
    for v0, v1 in ((54, 62), (86, 99)):                                # 东楼和主楼之间的玻璃连廊
        g.box(s, 111, 118, v0, v1, 1, top - 1, lambda x, y, z: C('bronze') if z % 4 == 1 or (x + y) % 3 == 0 else C('glass_dark'))
        g.box(s, 111, 118, v0, v1, top - 1, top, idx('wall', 6))
        g.box(s, 111, 118, v0, v1, 0, 1, idx('paving', 1))
    g.box(s, 112, 117, 54, 62, 1, top - 1, 0); g.box(s, 112, 117, 87, 98, 1, top - 1, 0)
    tower(s, *g.span(70, 84, 93, 106), top + 2)
    tower(s, *g.span(74, 88, 29, 42), top + 2, faces=((0, 1),))
    x0, x1, y0, y1 = g.span(139, 166, 93, 97)
    arcade(s, x0, x1, y0, y1, 'x', gate=(g.dx + 153, 8))               # 通往材料楼的拱廊和拱门
    g.box(s, 62, 92, 106, 114, 0, 1, idx('paving', 3))
    return save(cp, s, 'food-science-building', '食工楼', heading=COLLEGE)


def engineering(cp):
    g = Trace(COLLEGE, 115, 82.5, -545, -57.5)
    s = g.scene(14, 28, 228, 178, 42)
    Y, YL = C('granite_yellow'), C('granite_cream')
    south = lambda e: e['n'][1] < -0.5
    every = lambda e: True
    # 北面一排、东面和西南的长条楼
    classic(s, g.pts((31, 45), (68, 45), (68, 36), (82, 36), (82, 68), (31, 68)), plain=every)
    classic(s, g.rect(87, 38, 162, 62), plain=every)
    classic(s, g.pts((166, 43), (183, 43), (183, 55), (222, 55), (222, 78), (166, 78)), plain=every)
    classic(s, g.rect(170, 133, 218, 152), plain=every)
    classic(s, g.rect(20, 121, 68, 143), plain=every)
    classic(s, g.rect(77, 60, 89, 130), plain=every)
    classic(s, g.rect(155, 60, 167, 130), plain=every)
    # 低层：北楼南边的实验大厅、东侧平房、院子里的粉色拱廊亭
    for r, h in (((88, 62, 156, 81), 7), ((205, 78, 222, 131), 7), ((89, 106, 156, 112), 6)):
        p = s.plan(g.rect(*r))
        s.fill(p.mask, 0, 1, idx('paving', 1))
        s.walls(p, 1, h + 1, lambda t, L, k, e, x, y: YL if k == h - 1 else pane(x, y, k) if int(t) % 5 in (2, 3) and 1 <= k < 4 else Y, lining=C('shade'))
        s.fill(p.mask & (p.dist > 1), h - 1, h, C('roof_white'))
    p, top = classic(s, g.rect(111, 95, 136, 113), floors=2, pink=every)
    # 西面的报告厅：竖向深缝 + 蓝色天窗
    hall = s.plan(g.rect(20, 65, 58, 118))
    s.fill(hall.mask, 0, 1, idx('paving', 1))
    def slit(t, L, h, e, x, y):
        if h >= 17: return YL
        if e['n'][0] < -0.5 and abs(t - L / 2) < 4 and h < 5: return C('bronze') if h == 4 else C('glass_dark')
        return (C('bronze') if h % 6 == 5 else C('glass_dark')) if int(t) % 5 == 3 and 1 <= h < 15 and min(t, L - t) > 2 else Y
    s.walls(hall, 1, 19, slit, lining=C('shade'))
    s.fill(hall.mask & (hall.dist > 1), 17, 18, idx('wall', 6))
    sky = s.plan(g.rect(29, 73, 53, 110))
    s.fill(sky.mask, 17, 19, C('roof_blue'))
    s.fill(sky.wall, 17, 19, YL)
    # 南面主楼：粉色花岗岩，中间塔楼和两端角楼，院子上盖蓝色天窗
    _, top = classic(s, g.rect(72, 124, 165, 168), pink=south)
    core = s.plan(g.rect(84, 137, 152, 153))
    s.fill(core.mask, top, top + 2, C('roof_blue'))
    s.fill(core.wall, top, top + 3, YL)
    tower(s, *g.span(110, 126, 156, 170), top + 2)
    for u in (72, 151):                                  # 角楼
        x0, x1, y0, y1 = g.span(u, u + 14, 156, 169)
        tower(s, x0, x1, y0, y1, top, rise=6, faces=())
        for z in range(3, top - 3):
            for k in (5, 6, 7, 8): s.put(x0 + k, y0, z, C('bronze') if z % 5 == 0 else pane(x0 + k, 0, z))
    # 西南角塔：黑色玻璃帽
    g.box(s, 20, 33, 130, 145, 0, top + 5, 0)
    cap = s.plan(g.rect(20, 130, 33, 145))
    s.fill(cap.mask, 0, 1, idx('paving', 1))
    s.walls(cap, 1, top + 5, lambda t, L, h, e, x, y: (C('bronze') if int(t) % 3 == 0 or h in (top - 1, top + 3) else pane(x, y, h)) if h >= top - 1
            else C('glass_dark') if abs(t - L / 2) < 1.6 and h > 1 else Y, lining=C('shade'))
    s.fill(cap.mask, top + 4, top + 5, C('bronze'))
    g.box(s, 102, 134, 170, 177, 0, 1, idx('paving', 3))
    return save(cp, s, 'engineering-building', '工程楼', heading=COLLEGE)


# ================================================================ 体育教学中心、游泳馆

def sports_center(cp):
    """浅灰石材的两个方盒子，屋顶铺光伏板；北馆前面是带屋顶花园的玻璃裙房"""
    g = Trace(0, 0, 0, -540, -330, lean=3)
    s = g.scene(6, 0, 190, 122, 26)
    G, GD, GL = C('granite_grey'), C('granite_grey_dk'), idx('stone', 3)
    def stone(top, glazed):
        def st(t, L, h, e, x, y):
            if h < glazed:                                             # 底下一圈通长玻璃
                return idx('metal', 3) if int(t) % 6 == 0 else pane(x, y, h) if h < glazed - 1 else C('shade')
            if h == top - 2: return GL
            return GD if (h - glazed) % 3 == 0 and noise(int(t) // 5, h, e['L']) < 0.6 or noise(int(t) // 3, h) < 0.12 else G
        return st
    def hall(r, top, glazed, panels):
        p = s.plan(g.rect(*r))
        s.fill(p.mask, 0, 1, idx('paving', 1))
        s.walls(p, 1, top, stone(top, glazed), lining=C('shade'))
        s.fill(p.mask & (p.dist > 1), top - 2, top - 1, C('roof_white'))
        for u0, v0, u1, v1 in panels:                                  # 斜放的光伏板，一排排
            g.box(s, u0, u1, v0, v1, top - 2, top, lambda x, y, z: C('roof_blue') if (g.dy - y) % 5 < 3 else None)
    hall((11, 52, 57, 116), 15, 4, [(17, 58, 51, 110)])                # 游泳馆
    hall((84, 5, 184, 75), 19, 5, [(94, 10, 138, 66), (146, 10, 184 - 6, 45)])   # 体育教学中心
    link = s.plan(g.rect(57, 58, 84, 73))                              # 连廊
    s.fill(link.mask, 0, 1, idx('paving', 1))
    s.walls(link, 1, 8, lambda t, L, h, e, x, y: GL if h == 6 else idx('metal', 3) if int(t) % 4 == 0 else pane(x, y, h))
    s.fill(link.mask, 6, 7, C('roof_white'))
    pod = s.plan(g.rect(89, 75, 165, 115))                             # 玻璃裙房和屋顶花园
    s.fill(pod.mask, 0, 1, idx('paving', 1))
    s.walls(pod, 1, 10, lambda t, L, h, e, x, y: GL if h in (6, 7) else idx('metal', 3) if int(t) % 3 == 0 and h < 6 else pane(x, y, h) if h < 6 else C('glass_mid'), lining=C('shade'))
    s.fill(pod.mask & (pod.dist > 1), 7, 8, idx('paving', 1))
    for i, j in s.cells(pod.mask & (pod.dist > 3)):
        wave = math.sin(i * 0.17) * 4 + math.sin(j * 0.31 + i * 0.05) * 5
        if wave > -1:
            s.V[i, j, 7] = idx('grass', 0)
            if i % 6 == 2 and j % 6 == 3: s.V[i, j, 8:11] = [idx('trunk', 0), idx('foliage', 0), idx('foliage', 2)]
    return save(cp, s, 'sports-center', '体育教学中心')


# ================================================================ 信息楼：灰色竖肋 + 玻璃

def info_building(cp, lid, name, ids, H, links=()):
    polys = [cp.poly(i, H) for i in ids]
    s = Scene.around(polys, 28, 3)
    G, GD = C('granite_grey'), C('granite_grey_dk')
    for poly in links:                                    # 楼与楼之间的低矮连廊
        p = s.plan(poly)
        s.fill(p.mask, 0, 1, idx('paving', 1))
        s.walls(p, 1, 12, lambda t, L, h, e, x, y: G if h > 9 or int(t) % 4 == 0 else GD if h % 4 == 3 else pane(x, y, h), lining=C('shade'))
        s.fill(p.mask & (p.dist > 1), 10, 11, idx('wall', 8))
    for poly in polys:
        p = s.plan(poly)
        s.V[p.mask, 1:12] = 0
        s.fill(p.mask, 0, 1, idx('paving', 1))
        def st(t, L, h, e, x, y):
            if h >= 20: return G
            if min(t, L - t) < 1.2: return G
            if L < 24: return GD if h % 4 == 3 else G if abs(t - L / 2) > 2 else pane(x, y, h)   # 山墙：石材分缝
            seg = int(t / L * 5)
            if seg in (1, 3): return idx('metal', 3) if h % 4 == 3 else G if int(t) % 9 == 0 else pane(x, y, h)  # 整片玻璃
            return (G if int(t) % 3 == 0 else GD if h % 4 == 3 else pane(x, y, h)) if h > 0 else GD
        s.walls(p, 1, 23, st, lining=C('shade'))
        s.fill(p.mask & (p.dist > 1), 20, 21, idx('wall', 8))
        s.fill(p.mask & (p.dist > 6), 20, 24, G)
        s.fill(p.mask & (p.dist > 6.9), 24, 25, idx('wall', 8))
    return save(cp, s, lid, name, heading=H, osm_id=ids[0])


# ================================================================ 望海苑、望海餐厅

def wanghai_dorms(cp):
    """六层：灰褐色石基座带拱窗，黄墙，红瓦坡顶，临街立面中间有曲线山花"""
    ids = [f'way/{n}' for n in (1524718882, 1524718883, 1524718884, 1524718885, 1524718886, 1524718887, 1524718888, 1524718890)]
    polys = [cp.poly(i) for i in ids]
    s = Scene.around(polys, 34, 2)
    Y, YL, T = C('plaster_yellow'), C('plaster_cream'), C('granite_taupe')
    top = 1 + 4 + 5 * 3 + 2
    for poly in polys:
        p = s.plan(poly)
        s.fill(p.mask, 0, 1, idx('paving', 1))
        def st(t, L, h, e, x, y):
            edge = min(t, L - t)
            if h >= top - 2: return YL
            if h == 3: return YL
            pil = L > 40 and abs(abs(t - L / 2) - 7) < 0.6                 # 中段两侧的壁柱
            if h < 3: return T if edge < 2 or int(t) % 4 not in (1, 2) or h == 0 else pane(x, y, h)
            r = (h - 4) % 3
            if edge < 1.5 or pil: return YL if edge < 1.5 and int(h) % 2 else Y
            return pane(x, y, h) if r in (0, 1) and int(t) % 5 in (1, 3) else Y
        s.walls(p, 1, top, st, lining=C('shade'))
        mansard(s, p, top, dormer='none', rise=3, run=3)
        for i, j in s.cells(p.mask & (p.dist < 2)):                        # 去掉老虎窗，换成山花
            e = p.edges[p.edge[i, j]]
            d, t, L = p.dist[i, j], p.t[i, j], e['L']
            if d < 1: s.V[i, j, top:top + 2] = [C('tile_ouc'), 0]
            else: s.V[i, j, top + 1:top + 3] = [C('tile_ouc'), C('tile_ouc')]
            if L > 40 and abs(e['n'][1]) > 0.5:
                a = abs(t - L / 2)
                hh = 5 if a < 2.6 else 3 if a < 4.5 else 2 if a < 7 else 0
                if d < 1 and hh:
                    s.V[i, j, top:top + hh] = Y
                    s.V[i, j, top + hh] = YL
                    if a < 2.6 and int(a * 2) % 2: s.V[i, j, top + 2] = C('window_dark')
    return save(cp, s, 'wanghai-dorms', '望海苑', osm_id=ids[2])


def wanghai_canteen(cp):
    """三层，转角米黄色檐部、灰褐色石墙，南面六柱山花门廊，红瓦坡顶"""
    osm = 'way/1524718889'
    foot = cp.poly(osm)
    x0, x1 = min(p[0] for p in foot), max(p[0] for p in foot); y0, y1 = min(p[1] for p in foot), max(p[1] for p in foot)
    x0, x1, y0, y1 = map(round, (x0, x1, y0, y1))
    s = Scene(x0 - 4, y0 - 10, x1 + 4, y1 + 4, 30)
    Y, YL, T = C('plaster_yellow'), C('plaster_cream'), C('granite_taupe')
    p = s.plan(rect(x0, y0 + 5, x1, y1)); top = 16
    s.fill(p.mask, 0, 1, idx('paving', 1))
    def st(t, L, h, e, x, y):
        edge = min(t, L - t)
        if h in (9, 14): return YL
        wall = T if h < 9 else Y
        if edge < 5:                                                       # 转角的通高拱窗
            return pane(x, y, h) if 2 <= edge < 4 and 1 <= h < 8 else wall
        if e['n'][0] < -0.5 and abs(t - L / 2) < 6:                        # 西侧次入口小山花
            a = abs(t - L / 2)
            if h == 10 - int(a / 2): return YL
            if a < 2 and h < 7: return C('glass_dark')
            return T if h < 9 else Y
        return pane(x, y, h) if int(t) % 5 in (1, 3) and h % 5 in (1, 2, 3) else wall
    s.walls(p, 1, top, st, lining=C('shade'))
    mansard(s, p, top, dormer='none', rise=4, run=4)
    for i, j in s.cells(p.mask & (p.dist < 2)):
        d = p.dist[i, j]
        if d < 1: s.V[i, j, top:top + 3] = [C('tile_ouc'), 0, 0]
        else: s.V[i, j, top + 2:top + 4] = [0, 0]; s.V[i, j, top + 1] = C('tile_ouc')
    for z in range(8): s.box(x0 + 20 + z % 2, x0 + 24, y1 - 16, y1 - 12, top, top + 2, idx('wall', 6))
    # 南面门廊
    px0, px1 = x0 + 9, x1 - 9
    cx = (px0 + px1) / 2
    s.box(px0, px1, y0 - 1, y0 + 6, 1, top - 2, 0)
    s.box(px0, px1, y0 - 2, y0 + 6, 0, 1, idx('paving', 3))
    s.box(px0 + 1, px1 - 1, y0 + 5, y0 + 6, 1, top - 2, lambda x, y, z: C('bronze') if x % 5 == 0 or z % 5 == 0 else C('glass_mid') if abs(x - cx) < 8 else Y if x % 5 == 1 else pane(x, y, z))
    for k, x in enumerate((0, 6, 12, px1 - px0 - 14, px1 - px0 - 8, px1 - px0 - 2)):
        s.box(px0 + x, px0 + x + 2, y0, y0 + 2, 1, top - 2, T)
    s.box(px0 - 1, px1 + 1, y0 - 1, y0 + 6, top - 2, top, lambda x, y, z: YL if z == top - 1 or y == y0 - 1 else Y)
    half = (px1 - px0) / 2 + 1
    for k in range(7):
        w = half * (1 - k / 7)
        s.box(cx - w, cx + w, y0, y0 + 10, top + k, top + k + 1, C('tile_ouc'))
        s.box(cx - w, cx + w, y0 - 1, y0, top + k, top + k + 1, YL)
        if w > 3: s.box(cx - w + 2.5, cx + w - 2.5, y0 - 1, y0, top + k, top + k + 1, Y)
    for x in (-5, -2, 1, 4): s.box(cx + x, cx + x + 1, y0 - 1, y0, top + 2, top + 3, idx('decor', 2))
    return save(cp, s, 'wanghai-canteen', '望海餐厅', osm_id=osm)


# ================================================================ 听海苑、听海餐厅

def tinghai_dorm(cp, n, osm):
    """六层：长边是枣红色墙面套米黄色格构，山墙米黄色，枣红色基座，平屋顶"""
    poly = cp.poly(osm)
    s = Scene.around([poly], 30, 2)
    p = s.plan(poly)
    M, Y, YL, BZ = C('brick_maroon'), C('granite_yellow'), C('granite_cream'), C('bronze')
    top = 1 + 4 + 5 * 3 + 1
    s.fill(p.mask, 0, 1, idx('paving', 1))
    def st(t, L, h, e, x, y):
        edge = min(t, L - t)
        if h == top - 2: return BZ
        if h < 3:
            return M if edge < 1.5 or int(t) % 4 in (0, 3) or h == 0 else pane(x, y, h)
        if L < 28:                                                        # 山墙
            return pane(x, y, h) if abs(t - L * 0.45) < 0.8 and h % 3 else Y
        if edge < 1.2: return Y
        if h % 3 == 0: return YL                                          # 楼板线
        k = int(t) % 5
        return YL if k == 0 else M if k in (1, 4) else pane(x, y, h, 0.35)
    s.walls(p, 1, top, st, lining=C('shade'))
    s.fill(p.mask, top - 1, top, idx('wall', 6))
    s.fill(p.wall, top - 1, top + 1, YL)
    for i, j in s.cells(p.mask & (p.dist > 4)):                           # 光伏板和楼梯间
        t = p.t[i, j]
        if int(t) % 24 < 5: s.V[i, j, top:top + 3] = [Y, Y, idx('wall', 6)]
        elif int(t) % 3: s.V[i, j, top] = C('roof_white') if int(t) % 3 == 1 else C('roof_blue')
    return save(cp, s, f'tinghai-dorm-{n}', f'听海苑{n}号楼', osm_id=osm)


def tinghai_canteen(cp):
    """两层：米黄色石墙，二层转角是深褐色竖向格栅，白色屋面上一片设备"""
    osm = 'way/1524718909'
    poly = cp.poly(osm)
    s = Scene.around([poly], 18, 3)
    p = s.plan(poly)
    Y, YL, BZ = C('granite_yellow'), C('granite_cream'), C('bronze')
    s.fill(p.mask, 0, 1, idx('paving', 1))
    def st(t, L, h, e, x, y):
        nx, ny = e['n']
        louver = ny < -0.3 and (t > L * 0.4 if nx >= -0.3 else True) or nx > 0.5
        if h >= 11: return YL
        if louver and h >= 5: return BZ if int(t) % 2 or h in (5, 10) else C('bronze_lt') if h % 3 else C('glass_dark')
        if h < 5 and louver: return pane(x, y, h) if int(t) % 6 and h < 4 else Y
        return pane(x, y, h) if int(t) % 6 in (2, 3) and h in (1, 2, 6, 7, 8) else Y
    s.walls(p, 1, 13, st, lining=C('shade'))
    s.fill(p.mask & (p.dist > 1), 11, 12, C('roof_white'))
    for i, j in s.cells(p.mask & (p.dist > 5)):
        x, y = i + s.x0, j + s.y0
        if noise(x // 4, y // 3) < 0.22: s.V[i, j, 12:14] = [idx('metal', 5), C('roof_blue') if (x // 4) % 3 == 0 else C('roof_white')]
        elif x % 4 == 0: s.V[i, j, 11] = idx('wall', 6)
    return save(cp, s, 'tinghai-canteen', '听海餐厅', osm_id=osm)


def build():
    cp = Campus(SCHOOL)
    north, south = Trace(7.6, 70, 85, -260, -25), Trace(7.2, 70, 70, -260, 250)
    out = [
        learning_complex(cp), engineering(cp), materials(cp), food_science(cp), sports_center(cp),
        info_building(cp, 'info-north', '信息北楼', ['way/1524352143', 'way/1524352142', 'way/1524352141'], 7.6,
                      [north.rect(83, 123, 95, 143), north.rect(120, 90, 126, 111)]),
        info_building(cp, 'info-south', '信息南楼', ['way/1524352139', 'way/1524352140'], 7.2,
                      [south.rect(45, 27, 60, 43), south.rect(81, 54, 86, 77), south.rect(84, 82, 113, 100)]),
        wanghai_dorms(cp), wanghai_canteen(cp), tinghai_canteen(cp)
    ]
    for n, w in {1: 906, 2: 907, 3: 908, 4: 903, 5: 904, 6: 905, 7: 901, 8: 902, 9: 910}.items():
        out.append(tinghai_dorm(cp, n, f'way/1524718{w}'))
    return out
