"""清华大学的特色建筑。

外观依据清华大学官网“校园风光”的实拍照片，平面取自 OSM 和卫星影像。
坐标都在“建筑自己的坐标系”里：整个校园绕原点转过 heading 度之后，墙和格子对齐（x 东、y 北，米）。
"""
import math
import numpy as np
from palette import idx, named as C
from kit import Campus, Scene, noise, rect, save

SCHOOL, OSM = 'tsinghua', 'relation/7469216'
WHITE, WHITE2, PAVE = idx('stone', 3), idx('stone', 0), idx('paving', 1)


def pane(x, y, z, lit=0.3):
    """窗户：一部分夜里会亮"""
    return C('window_dark') if noise(x, y, z // 3, 11) < lit else C('glass_dark')


def red(x, y, z):
    return C('brick_red_dk') if noise(x, y, z, 5) < 0.18 else C('brick_red')


def grey(x, y, z):
    return C('brick_grey_dk') if noise(x, y, z, 5) < 0.25 else C('brick_grey')


# ---------------------------------------------------------------- 屋顶

def roof(s, p, z, f, tile, eave=1.3, where=None):
    """瓦屋顶：离墙边 d 米处的高度是 f(d)，四面起坡，自动得到屋脊和斜脊；eave 是出檐"""
    T, TD = C(tile), C(tile + '_dk')
    for i, j in s.cells(p.mask):
        if where is not None and not where(i, j): continue
        d = p.dist[i, j]
        hi = max(0, math.floor(f(d) + 0.35))
        lo = max(0, math.floor(f(max(d - 1, 0)) + 0.35))
        for k in range(min(lo, hi), hi + 1):
            s.V[i, j, z + k] = TD if noise(i, j, 9) < 0.2 else T
    if eave:
        ring = ~p.mask & (p.dist > -eave)
        if where is not None:
            w = np.zeros_like(ring)
            for i, j in s.cells(ring): w[i, j] = where(i, j)
            ring &= w
        ring &= s.V[:, :, z] == 0
        s.fill(ring, z, z + 1, TD)


def pitch(k, top=99):
    return lambda d: min(d * k, top)


def gable(s, x0, x1, y0, y1, z, rise, tile, axis='x', wall=None, coping=None):
    """双坡屋顶，axis 是屋脊方向；两端山墙用 wall(x, y, z) 填，coping 是山墙压顶"""
    T, TD = C(tile), C(tile + '_dk')
    a0, a1, b0, b1 = (x0, x1, y0, y1) if axis == 'x' else (y0, y1, x0, x1)
    half = (b1 - b0) / 2
    for b in range(b0, b1):
        d = half - abs(b + 0.5 - (b0 + b1) / 2)
        hi = math.floor(d * rise / half + 0.35)
        lo = max(0, math.floor((d - 1) * rise / half + 0.35))
        for a in range(a0, a1):
            x, y = (a, b) if axis == 'x' else (b, a)
            end = a in (a0, a1 - 1)
            if end and wall:
                for k in range(0, hi): s.put(x, y, z + k, wall(x, y, z + k))
                s.put(x, y, z + hi, coping or wall(x, y, z + hi))
                if coping: s.put(x, y, z + hi + 1, coping)
            else:
                for k in range(min(lo, hi), hi + 1): s.put(x, y, z + k, TD if noise(x, y, 9) < 0.2 else T)


def flat(s, p, z, deck=None, rim=None, rim_h=1):
    s.fill(p.mask & (p.dist > 0.9), z, z + 1, deck or idx('wall', 6))
    if rim is not None:
        s.fill(p.wall, z, z + rim_h, rim)


# ---------------------------------------------------------------- 立面

def bays(t, L, bay):
    """把一面墙均分成开间，返回离开间中线的距离（墙角留 1 米）"""
    n = max(1, round((L - 2) / bay))
    w = (L - 2) / n
    return abs((t - 1) % w - w / 2), w


def red_brick(floors, fh=4, bay=7, ground='rect', trim=None, base=1):
    """红砖楼：每个开间两扇窗；ground='arch' 时首层是拱窗配混凝土过梁"""
    trim = trim or WHITE2
    def st(t, L, h, e, x, y):
        if h < base: return idx('stone', 6)
        k, r = divmod(h - base, fh)
        if k >= floors: return trim
        edge = min(t, L - t)
        c, w = bays(t, L, bay)
        if edge < 1.6 or not 0.5 < c < min(2.6, w / 2 - 0.4): return red(x, y, h)
        if k == 0 and ground == 'arch':
            if r == fh - 1: return trim
            return pane(x, y, h) if r < fh - 1 and (r < fh - 2 or c > 1) else red(x, y, h)
        if r == 0 and k > 0: return trim if ground == 'arch' else red(x, y, h)
        return pane(x, y, h) if 1 <= r < fh - 1 else red(x, y, h)
    return st


def block(s, p, z1, style, z0=1):
    s.fill(p.mask, 0, 1, PAVE)
    s.walls(p, z0, z1, style, lining=C('shade'))


def turned(cx, cy, nx, ny, w, out, back):
    """朝 (nx, ny) 方向的矩形：宽 w，从 (cx, cy) 往外伸 out、往里退 back"""
    k = math.hypot(nx, ny); nx, ny = nx / k, ny / k
    tx, ty = -ny, nx
    q = lambda a, b: (cx + tx * a + nx * b, cy + ty * a + ny * b)
    return [q(-w / 2, -back), q(w / 2, -back), q(w / 2, out), q(-w / 2, out)]


def faces(e, nx, ny):
    return e['n'][0] * nx + e['n'][1] * ny > 0.85


# ================================================================ 大礼堂

def build_auditorium():
    """红砖希腊十字平面，四面山墙压白石；八角鼓座上是铜皮大穹顶，南面白色柱廊。
    返回体素数组（32 × 46 × 30），正门朝 -Y。和草坪合成一个 .vox，见 make.py。"""
    s = Scene(0, 0, 32, 46, 30)
    CU, CUD, CUL = C('copper'), C('copper_dk'), C('copper_lt')
    s.box(6, 26, 0, 46, 0, 1, WHITE2); s.box(0, 32, 14, 35, 0, 1, WHITE2)

    def tall(c, h):                                       # 三联高拱窗
        k = c // 3
        return h <= 9 - (0 if k == 0 else 1)
    def wing(t, L, h, e, x, y):
        a = abs(t - L / 2)
        if h == 0: return WHITE2
        if abs(e['n'][0]) > 0.5 and L > 15 and a < 5:
            k = int(a + 1.5) // 3
            if (a + 1.5) % 3 < 2 and 2 <= h <= 9 - k: return idx('window_lit', 1) if noise(x, y, 2) < 0.7 else C('glass_dark')
            if (a + 1.5) % 3 < 2 and h == 10 - k: return WHITE2
        if h == 1: return WHITE2
        return red(x, y, h)
    arms_ew, arms_ns = s.plan(rect(0, 14, 32, 35)), s.plan(rect(6, 10, 26, 35))
    s.walls(arms_ew, 1, 12, wing, lining=C('shade')); s.walls(arms_ns, 1, 12, wing, lining=C('shade'))
    s.box(1, 31, 15, 34, 1, 11, 0); s.box(7, 25, 11, 34, 1, 11, 0)
    gable(s, 0, 32, 14, 35, 11, 5, 'tile_xuetang', 'x', red, WHITE)
    gable(s, 6, 26, 10, 35, 11, 5, 'tile_xuetang', 'y', red, WHITE)
    for x in range(10, 22):                                # 南山墙的大拱窗
        a = abs(x + 0.5 - 16)
        for z in range(11, 16):
            if a < 5.5 - (z - 11) * 1.1 and a % 3.6 < 2.8: s.put(x, 10, z, idx('window_lit', 1))

    # 北面后台、南面门厅
    stage = s.plan(rect(6, 34, 26, 46))
    s.walls(stage, 1, 12, red_brick(2, 5, 6), lining=C('shade')); flat(s, stage, 11, rim=WHITE, rim_h=2)
    s.box(7, 25, 34, 36, 1, 11, 0)
    hall = s.plan(rect(6, 5, 26, 11))
    s.walls(hall, 1, 11, lambda t, L, h, e, x, y: WHITE2 if h in (0, 9) else red(x, y, h)); flat(s, hall, 10, rim=WHITE)
    s.box(7, 25, 10, 11, 1, 7, 0)
    for c in (10, 15, 20):                                 # 三个门
        s.box(c - 1, c + 3, 5, 6, 1, 8, WHITE)
        s.box(c, c + 2, 5, 6, 1, 5, 0)
        s.box(c, c + 2, 5, 6, 5, 6, idx('window_lit', 1))
    for x, y0, y1 in ((9, 7, 9), (22, 7, 9)): s.box(x, x + 1, y0, y1, 1, 2, idx('wood', 1))

    # 白色柱廊：四根大柱、檐部、女儿墙
    s.box(6, 26, 0, 5, 0, 1, WHITE)
    for x in (7, 12, 18, 23):
        s.box(x, x + 2, 1, 3, 1, 9, WHITE); s.box(x - (x < 16), x + 2 + (x > 16), 1, 3, 9, 10, WHITE2)
    s.box(6, 26, 1, 6, 10, 12, WHITE); s.box(5, 27, 0, 6, 12, 13, WHITE2)
    s.box(6, 26, 1, 2, 13, 14, WHITE)
    for x in (6, 7, 24, 25, 12, 19): s.put(x, 1, 14, WHITE)
    s.box(13, 19, 1, 2, 11, 12, lambda x, y, z: idx('decor', 0) if x % 2 else None)      # 匾额

    # 八角鼓座、三级铜皮台阶、低穹顶
    cx, cy = 16, 25
    for i, j in np.ndindex(32, 46):
        dx, dy = abs(i + 0.5 - cx), abs(j + 0.5 - cy)
        o = max(dx, dy, (dx + dy) / 1.414)
        r = math.hypot(dx, dy)
        if o <= 11:
            s.V[i, j, 1:19] = np.where(s.V[i, j, 1:19] > 0, s.V[i, j, 1:19], 0)
            if o > 10:
                for z in range(11, 18):
                    s.V[i, j, z] = WHITE2 if z == 17 else idx('window_lit', 1) if z == 16 and int(math.degrees(math.atan2(dy, dx)) / 7.5) % 2 else red(i, j, z)
            elif s.V[i, j, 11:18].any(): s.V[i, j, 11:18] = 0
            s.V[i, j, 18] = CUD
        for k, (rr, z) in enumerate(((11.0, 19), (10.3, 20))):
            if r <= rr: s.V[i, j, z] = CUD if k else CU
        if r <= 9.6:                                       # 球冠：底半径 9.6，高 7
            R = (9.6 ** 2 + 7 ** 2) / 14
            h = math.sqrt(max(0, R * R - r * r)) - (R - 7)
            rib = int((math.degrees(math.atan2(j + 0.5 - cy, i + 0.5 - cx)) + 360) / 11.25) % 2
            for z in range(21, 21 + max(1, round(h))): s.V[i, j, z] = CUL if rib else CU
    s.box(14, 18, 23, 27, 27, 28, CUD); s.box(15, 17, 24, 26, 28, 29, CU)
    s.box(12, 20, 21, 29, 12, 18, 0)
    return s.V


# ================================================================ 大草坪周围的早期建筑

def brick_hall(cp, lid, name, osm, floors, H, fh=4, wall=None, tile='tile_brown', k=0.6):
    """灰褐色四坡顶的红砖教学楼（同方部和二校门边的平房是青砖）"""
    poly = cp.poly(osm, H)
    s = Scene.around([poly], 30, 4)
    p = s.plan(poly)
    top = 2 + floors * fh
    base = red_brick(floors, fh, 6.5)
    def st(t, L, h, e, x, y):
        v = base(t, L, h, e, x, y)
        return wall(x, y, h) if wall and v in (C('brick_red'), C('brick_red_dk')) else v
    block(s, p, top, st)
    roof(s, p, top, pitch(k, 7), tile, eave=1.6)
    return save(cp, s, lid, name, heading=H, osm_id=osm)


def west_lecture_hall(cp):
    """西阶梯教室：双坡顶，朝草坪的山墙上是一个通高的大拱门"""
    H, osm = -4, 'way/80716732'
    poly = cp.poly(osm, H)
    x0, x1 = round(min(q[0] for q in poly)), round(max(q[0] for q in poly))
    y0, y1 = round(min(q[1] for q in poly)), round(max(q[1] for q in poly))
    s = Scene(x0 - 3, y0 - 3, x1 + 3, y1 + 3, 22)
    p = s.plan(rect(x0, y0, x1, y1))
    block(s, p, 9, red_brick(2, 4, 6))
    gable(s, x0, x1, y0, y1, 8, 6, 'tile_brown', 'x', red, WHITE)
    cy = (y0 + y1) / 2
    for y in range(y0, y1):
        a = abs(y + 0.5 - cy)
        for z in range(1, 13):
            r = math.hypot(a, max(0, z - 7))
            if r < 3.6: s.put(x1 - 1, y, z, C('bronze') if a > 2.6 or z in (4, 8) else C('glass_mid') if z > 4 or a > 1 else C('window_dark'))
            elif r < 4.7: s.put(x1 - 1, y, z, C('brick_red_dk'))
    return save(cp, s, 'west-lecture-hall', '西阶梯教室', heading=H, osm_id=osm)


# ================================================================ 二校门

def second_gate(cp):
    """白色西式牌坊：中间大拱门，两边小拱门带涡卷，青砖壁柱，成对的白色圆柱"""
    cx, cy = -230, -286
    s = Scene(cx - 12, cy - 6, cx + 13, cy + 6, 18)
    ink = idx('metal', 4)
    s.box(cx - 9, cx + 10, cy - 4, cy + 4, 0, 1, idx('paving', 3))
    for ix in range(-8, 9):
        a = abs(ix)
        for iy in range(-4, 4):
            deep = iy if iy >= 0 else -iy - 1              # 0 是墙心，往外 1、2、3
            for z in range(1, 16):
                c = None
                if a <= 2:                                 # 中间拱门、“清华园”匾、女儿墙
                    if deep == 0:
                        if z >= 8 or z == 7 and a == 2: c = WHITE
                        if z == 9 and ix in (-2, 0, 2) and iy < 0: c = ink
                        if z > 13 or z == 13 and a == 2: c = None
                    if deep == 1 and z == 11: c = WHITE
                elif a <= 5:                               # 青砖墩和双柱
                    if deep == 0:
                        c = WHITE if a == 3 or z >= 10 else grey(ix, iy, z) if z % 3 else C('brick_grey_dk')
                        if z > 14 or z == 14 and a == 5: c = None
                    if deep == 1:
                        if a in (3, 5) and 2 <= z <= 8: c = WHITE
                        if z == 1: c = idx('stone', 6)
                        if z == 9: c = WHITE2 if a != 4 else C('brick_grey')
                        if z in (10, 11, 12): c = WHITE
                    if deep == 2 and z == 11: c = WHITE2
                else:                                      # 小拱门和涡卷
                    if deep == 0:
                        if a == 8: c = grey(ix, iy, z) if z <= 5 else WHITE if z <= 7 else None
                        elif z >= 5: c = WHITE if z <= 6 or z == 7 or z == 8 and a == 6 else None
                        elif z == 4 and a == 6: c = WHITE
                    if deep == 1 and a == 8 and z in (6, 7): c = WHITE2
                if a == 6 and deep <= 1 and z == 11: c = WHITE2
                if c is not None: s.put(cx + ix, cy + iy, z, c)
    return save(cp, s, 'second-gate', '二校门')


# ================================================================ 清华学堂

def tsinghua_xuetang(cp):
    """两层青砖楼，白石檐口和窗套，红瓦坡顶；转角是白色门廊和带红瓦盔顶的角楼"""
    H, osm = -4.9, 'way/83805067'
    poly = cp.poly(osm, H)
    s = Scene.around([poly], 30, 6)
    p = s.plan(poly)
    EAVE = 11
    def st(t, L, h, e, x, y):
        z = h + 1
        edge = min(t, L - t)
        if z == EAVE - 1: return WHITE if int(t) % 2 else WHITE2
        if z == EAVE - 2: return WHITE
        if z == 1: return idx('stone', 6)
        if z == 6: return WHITE2                             # 腰线
        c, _ = bays(t, L, 4)
        if edge < 1.5 or c > 1: return grey(x, y, z)
        r = z - 2 if z < 6 else z - 7
        if r == 3 or (z >= 7 and r == 2): return WHITE       # 窗楣
        return pane(x, y, z)
    block(s, p, EAVE, st)
    roof(s, p, EAVE, pitch(0.8), 'tile_xuetang')
    # 屋面上的小老虎窗
    for i, j in s.cells(p.mask & (p.dist > 2) & (p.dist <= 3)):
        e = p.edges[p.edge[i, j]]
        if e['L'] > 30:
            t = p.t[i, j]
            if 8 < t < e['L'] - 8 and int(t) % 12 < 2:
                s.V[i, j, EAVE + 2:EAVE + 4] = [C('window_dark'), C('tile_xuetang_dk')]

    def pavilion(quad, front, tall=13, entry=False):
        q = s.plan(quad)
        s.V[q.mask, 1:] = 0
        def pv(t, L, h, e, x, y):
            z = h + 1
            a = abs(t - L / 2)
            if z >= tall - 1: return WHITE if z == tall - 1 or min(t, L - t) < 2 or int(t) % 3 else None
            if z == tall - 2: return WHITE2
            if z == 1: return idx('stone', 6)
            if front and faces(e, *front):
                if not entry:
                    return WHITE if a < 3 and (a >= 1.6 or z in (6, 10)) else pane(x, y, z) if a < 1.6 and z != 6 else grey(x, y, z)
                if a < 4:                                    # 白石门廊：下门、中阳台、上双柱
                    if z <= 4: return C('bronze') if a < 1.2 else idx('metal', 2) if 2 < a < 3 and z in (2, 3) else WHITE
                    if z == 5: return WHITE
                    if z == 6: return WHITE2 if int(t) % 2 else WHITE
                    if z <= 9: return WHITE if a > 3 or a < 0.6 or 2 < a <= 3 else pane(x, y, z)
                    return idx('metal', 4) if z == 10 and int(a * 2) % 3 == 0 and a < 3 else WHITE
                return grey(x, y, z)
            c, _ = bays(t, L, 4)
            return pane(x, y, z) if c < 1 and z not in (5, 6, 10) and min(t, L - t) > 1.5 else grey(x, y, z)
        s.fill(q.mask, 0, 1, PAVE)
        s.walls(q, 1, tall + 1, pv, lining=C('shade'))
        inner = q.mask & (q.dist > 1)
        s.V[inner, tall - 1:tall + 1] = 0
        # 盔顶：先陡后缓
        for i, j in s.cells(inner):
            d = q.dist[i, j] - 1
            f = lambda d: d * 1.8 if d < 2.4 else 4.3 + (d - 2.4) * 0.7
            hi, lo = math.floor(f(d)), max(0, math.floor(f(max(d - 1, 0))))
            for k in range(min(lo, hi), hi + 1): s.V[i, j, tall - 1 + k] = C('tile_xuetang_dk') if k == 4 else C('tile_xuetang')
        if front and entry:                                  # 盔顶上的圆窗
            fx, fy = front
            bx, by = quad[2][0] + (quad[3][0] - quad[2][0]) / 2 - fx * 2.6, quad[2][1] + (quad[3][1] - quad[2][1]) / 2 - fy * 2.6
            s.put(bx, by, tall + 1, C('window_dark')); s.put(bx, by, tall + 2, WHITE)
    pavilion(turned(-187, -130.5, -0.64, -0.77, 13, 1.6, 11), (-0.64, -0.77), tall=14, entry=True)     # 西南角：题名的正门
    pavilion(turned(-88.5, -130.5, 0.76, -0.65, 13, 1.6, 11), (0.76, -0.65), tall=14)
    pavilion(rect(-194, -101, -180, -89), (0, 1), 12)
    pavilion(rect(-98, -103, -83, -91), (0, 1), 12)
    # 南面正中的白色小山花
    s.box(-141, -134, -137, -134, 1, EAVE + 2, lambda x, y, z: WHITE if z >= EAVE - 1 or x in (-141, -135) else pane(x, y, z) if x in (-139, -137) and z % 5 in (2, 3) else grey(x, y, z))
    s.box(-140, -135, -137, -134, EAVE + 2, EAVE + 3, WHITE)
    s.box(-140, -135, -134, -128, EAVE, EAVE + 3, C('tile_xuetang'))
    return save(cp, s, 'tsinghua-xuetang', '清华学堂', heading=H, osm_id=osm)


# ================================================================ 科学馆

def science_hall(cp):
    """三层红砖楼，灰褐色大坡顶上开两对长条老虎窗，东面正中是小山花下的拱门"""
    H, osm = -4, 'way/79701310'
    s = Scene(-295, -98, -260, -25, 26)
    p = s.plan(rect(-290, -92, -269, -31))
    EAVE = 14
    block(s, p, EAVE, red_brick(3, 4, 6.5))
    roof(s, p, EAVE, pitch(0.62), 'tile_brown', eave=1.6)
    my = -61.5
    for side in (1, -1):                                     # 东西两坡的长条老虎窗
        for c in (my - 14, my + 14):
            for iy in range(math.floor(c - 5), math.floor(c + 5)):
                for d in range(4, 9):
                    x = -270 - d if side > 0 else -290 + d
                    top = EAVE + 5
                    s.V[x - s.x0, iy - s.y0, EAVE + 2:top] = (C('window_dark') if (iy + 1) % 5 else WHITE) if d == 4 else 0
                    s.put(x, iy, top, C('tile_brown_dk'))
    # 正中凸出一格的门脸
    for iy in range(-6, 6):
        a = abs(iy + 0.5); y = my + iy + 0.5
        top = EAVE + 4 - math.floor(a * 0.8)
        for z in range(1, top + 1):
            c = red(int(y), 3, z)
            if z == top: c = WHITE
            elif z <= 6 and a < 3:
                c = None if a < 2 and z <= 4 else idx('window_lit', 1) if a < 2 and z == 5 else WHITE
            elif z in (8, 9, 12) and 0.9 < a < 3.6: c = pane(3, int(y), z)
            for x in (-269, -268):
                if c is not None: s.put(x, y, z, c)
                elif x == -269: s.put(x, y, z, C('bronze') if z == 4 or a > 1 else C('window_dark'))
        for k in range(3):
            if a < 5: s.box(-267, -264 + k, math.floor(y), math.floor(y) + 1, 0, 1, idx('paving', 3))
    s.box(-267, -266, my - 4, my + 4, 1, 2, WHITE2)
    return save(cp, s, 'science-hall', '科学馆', heading=H, osm_id=osm)


# ================================================================ 图书馆

LIB = -4


def library_old(cp):
    """老馆：红砖、灰瓦四坡顶，两翼成直角，转角处是朝西南的正门；东面是平顶书库"""
    osm = 'relation/20779765'
    poly, holes = cp.poly(osm, LIB), cp.holes(osm, LIB)
    s = Scene.around([poly], 30, 5)
    EAVE = 11
    p = s.plan(poly, holes)
    block(s, p, EAVE, red_brick(2, 5, 6, ground='arch', trim=C('granite_grey')))
    stack = lambda i, j: s.x0 + i + 0.5 > -127.5 or (s.x0 + i + 0.5 > -138 and s.y0 + j + 0.5 > 139)   # 书库是平顶
    roof(s, p, EAVE, pitch(0.6), 'tile_brown', where=lambda i, j: not stack(i, j))
    for i, j in s.cells(p.mask):
        if stack(i, j):
            s.V[i, j, EAVE:EAVE + 3] = red(i, j, 0) if p.wall[i, j] else 0
            s.V[i, j, EAVE + 2] = C('granite_grey') if p.wall[i, j] else idx('wall', 6)
    # 转角正门：高一层的方楼，三个通高拱窗
    q = s.plan(turned(-157, 141.5, -0.73, -0.68, 21, 2.5, 17))
    s.V[q.mask, 1:] = 0
    top = 15
    def st(t, L, h, e, x, y):
        z = h + 1; a = abs(t - L / 2)
        if z >= top - 1: return C('granite_grey')
        if faces(e, -0.73, -0.68):
            k = int((a + 2.2) // 4.4); u = abs((a + 2.2) % 4.4 - 2.2)
            if k < 2 or a < 6.6:
                if z == 1: return WHITE2 if a > 6 else None if u < 1.3 else WHITE2
                if u < 1.3 and z <= 11: return C('bronze') if z == 6 else (None if z <= 4 else idx('window_lit', 1)) if a < 6.6 else red(x, y, z)
                if u < 1.3 and z == 12 or u >= 1.3 and z <= 5: return WHITE2
            return red(x, y, z)
        c, _ = bays(t, L, 5)
        return pane(x, y, z) if c < 1.1 and z % 6 in (2, 3, 4) else red(x, y, z)
    s.fill(q.mask, 0, 1, PAVE)
    s.walls(q, 1, top, st, lining=C('shade'))
    s.fill(q.mask & (q.dist > 3) & (q.dist <= 4), 1, 6, C('window_dark'))
    for i, j in s.cells(q.mask & (q.dist > 1) & (q.dist <= 3)): s.V[i, j, 1:6] = 0
    roof(s, q, top, pitch(0.62), 'tile_brown', eave=1.6)
    return save(cp, s, 'library-old', '图书馆老馆', heading=LIB, osm_id=osm)


def library_yifu(cp):
    """逸夫馆：四层红砖主体，混凝土檐部，东入口有拱形门架和石材横幅；南面是坡顶阅览室围成的院子"""
    osm = 'relation/20779764'
    poly, holes = cp.poly(osm, LIB), cp.holes(osm, LIB)
    s = Scene.around([poly], 32, 4)
    CON = C('granite_grey')
    low = s.plan(poly, holes)
    EAVE, TOP = 10, 17
    tall = lambda i, j: s.y0 + j + 0.5 > 152.5 and s.x0 + i + 0.5 < -262
    block(s, low, EAVE, red_brick(2, 4, 5.5, ground='arch', trim=CON))
    roof(s, low, EAVE, pitch(0.55), 'tile_brown', where=lambda i, j: not tall(i, j))
    # 主体
    p = s.plan([(-319, 153), (-263, 153), (-263, 211), (-276, 211), (-276, 207), (-303, 207), (-303, 210), (-319, 210)])
    s.V[p.mask, 1:] = 0
    def st(t, L, h, e, x, y):
        z = h + 1; a = abs(t - L / 2)
        if z >= TOP - 3: return CON if z != TOP - 3 else C('granite_grey_dk')
        if faces(e, 1, 0) and L > 40 and a < 13:             # 东入口
            if z <= 9 and a < 6:
                ring = math.hypot(a, max(0, z - 5))
                if 2.2 < ring <= 3.4 and (z > 5 or a <= 3.4): return red(x, y, z)
                return C('glass_mid') if a % 2.4 < 1.8 else idx('metal', 3)
            if z in (10, 11): return C('granite_grey_dk') if a < 9 else red(x, y, z)
            if z == 12 or z == 13: return CON if a < 9 else red(x, y, z)
            if z in (9,) and a < 9: return C('glass_dark')
        c, _ = bays(t, L, 5)
        return pane(x, y, z) if z % 4 in (2, 3) and 0.4 < c < 1.9 and min(t, L - t) > 2 else red(x, y, z)
    block(s, p, TOP, st)
    flat(s, p, TOP - 2, CON)
    # 中间抬高的大厅：深色侧窗，褐色坡顶，顶上是采光格
    hall = s.plan(rect(-313, 161, -273, 202))
    s.walls(hall, TOP - 1, TOP + 3, lambda *a: C('shade') if int(a[0]) % 3 else idx('metal', 3))
    f = lambda d: d * 0.6 if d < 9 else 5.4
    roof(s, hall, TOP + 3, f, 'tile_brown')
    for i, j in s.cells(hall.mask & (hall.dist > 11)):
        s.V[i, j, TOP + 8] = C('roof_white') if (i + j) % 2 else C('glass_mid')
    s.box(-263, -259, 172, 192, 0, 1, idx('paving', 3))
    return save(cp, s, 'library-yifu', '图书馆逸夫馆', heading=LIB, osm_id=osm)


def library_north(cp):
    """李文正馆：五层红砖主体，四边斜屋面，中间玻璃采光顶；西侧一条坡顶长廊，南坡一排天窗"""
    osm = 'way/852646108'
    poly = cp.poly(osm, LIB)
    s = Scene.around([poly], 32, 4)
    CON = C('granite_grey')
    low = s.plan(poly)
    block(s, low, 12, red_brick(2, 5, 5.5, ground='arch', trim=CON))
    west = lambda i, j: s.x0 + i + 0.5 < -279.5
    roof(s, low, 12, pitch(0.6), 'tile_brown', where=west)
    for i, j in s.cells(low.mask):
        if west(i, j):
            e = low.edges[low.edge[i, j]]
            if e['n'][1] < -0.5 and e['L'] > 20 and 3 < low.dist[i, j] <= 5 and int(low.t[i, j]) % 4 < 2:
                s.V[i, j, 12:16][s.V[i, j, 12:16] > 0] = C('roof_white')
    p = s.plan([(-279, 220), (-221, 220), (-221, 250), (-230, 260), (-279, 260)])
    s.V[p.mask, 1:] = 0
    block(s, p, 21, red_brick(5, 4, 5.5, trim=CON))
    f = lambda d: d * 0.7 if d < 6 else 4.2
    roof(s, p, 20, f, 'tile_brown', eave=0)
    s.fill(p.wall, 20, 21, CON)
    for i, j in s.cells(p.mask & (p.dist >= 6)):
        s.V[i, j, 24] = idx('wall', 6)
        x, y = s.x0 + i, s.y0 + j
        if -258 <= x < -246 and 234 <= y < 246: s.V[i, j, 24:26] = [C('glass_mid'), C('roof_white') if x % 4 == 0 or y % 4 == 0 else C('glass_mid')]
    return save(cp, s, 'library-north', '图书馆李文正馆（北馆）', heading=LIB, osm_id=osm)


# ================================================================ 西体育馆

def west_gym(cp):
    """1919 年的老体育馆：东面三个连续山花大拱窗，前面一排白石柱廊，两翼低矮坡顶；后面接着大馆"""
    H, osm = -4.4, 'way/226623363'
    s = Scene(-534, 160, -442, 238, 26)
    EAVE = 10
    # 后馆（泳池和训练馆）
    back = s.plan(rect(-530, 179, -496, 219))
    block(s, back, 9, red_brick(2, 4, 6))
    gable(s, -530, -496, 179, 219, 8, 6, 'tile_brown', 'y', red, idx('stone', 6))
    link = s.plan(rect(-497, 179, -470, 223))
    block(s, link, 7, red_brick(1, 5, 6)); flat(s, link, 6, rim=idx('stone', 6))
    s.box(-494, -478, 197, 200, 6, 8, C('roof_white'))
    # 南北两翼
    for y0, y1 in ((215, 234), (164, 185)):
        w = s.plan(rect(-471, y0, -453, y1))
        block(s, w, 8, red_brick(2, 3, 6)); roof(s, w, 8, pitch(0.6), 'tile_brown', eave=1.6)
    # 主厅
    y0, y1 = 183, 217
    m = s.plan(rect(-473, y0, -452, y1))
    s.V[m.mask, 1:] = 0
    block(s, m, EAVE, lambda t, L, h, e, x, y: red(x, y, h))
    gable(s, -473, -452, y0, y1, EAVE, 7, 'tile_brown', 'y', red, idx('stone', 6))
    s.box(-464, -461, y0 + 4, y1 - 4, EAVE + 6, EAVE + 9, lambda x, y, z: C('tile_brown_dk') if z == EAVE + 8 else C('glass_mid'))   # 屋脊天窗
    s.box(-459, -456, y0 + 4, y1 - 4, EAVE + 3, EAVE + 6, lambda x, y, z: (C('glass_mid') if y % 4 else C('roof_white')) if s.get(x, y, z) and not s.get(x, y, z + 1) else None)
    for c in (y0 + 6, y0 + 17, y0 + 28):                     # 三个连续山花和半圆大窗
        for iy in range(-6, 6):
            a = abs(iy + 0.5)
            if not y0 <= c + iy < y1: continue
            top = EAVE + 4 - math.floor(a * 0.6)
            for x in range(-458, -451):
                if x < -452:
                    if not s.get(x, c + iy, top): s.put(x, c + iy, top, C('tile_brown'))
                    continue
                for z in range(6, top + 1):
                    win = a * a / 12 + (z - 7) ** 2 / 14 < 1 and z >= 7
                    s.put(x, c + iy, z, idx('stone', 6) if z == top else (idx('window_lit', 1) if iy % 3 else idx('metal', 3)) if win else red(x, c + iy, z))
    # 白石柱廊和屋顶栏杆
    s.box(-452, -447, y0, y1, 0, 1, idx('paving', 3))
    s.box(-452, -447, y0, y1, 5, 6, WHITE2)
    s.box(-448, -447, y0, y1, 6, 7, lambda x, y, z: WHITE2 if (y - y0) % 4 == 0 else idx('metal', 3))
    for y in range(y0, y1, 3): s.box(-448, -447, y, y + 1, 1, 5, WHITE2)
    s.box(-453, -452, y0 + 1, y1 - 1, 1, 5, lambda x, y, z: C('bronze') if (y - y0) % 3 == 0 or z == 4 else C('window_dark'))
    s.box(-445, -444, 199, 200, 0, 19, idx('metal', 5))       # 旗杆
    return save(cp, s, 'west-gymnasium', '西体育馆', heading=H, osm_id=osm)


# ================================================================ 天文台

def observatory(cp):
    """灰白色八角塔，四面有小阳台，顶上银色圆顶"""
    osm = 'way/1070554922'
    foot = cp.poly(osm)
    cx = round(sum(p[0] for p in foot) / 8); cy = round(sum(p[1] for p in foot) / 8)
    s = Scene(cx - 9, cy - 9, cx + 9, cy + 9, 38)
    G, GD, M = idx('wall', 1), idx('stone', 6), C('roof_white')
    for i, j in np.ndindex(18, 18):
        dx, dy = i + 0.5 - 9, j + 0.5 - 9
        ax, ay = abs(dx), abs(dy)
        o, r = max(ax, ay, (ax + ay) / 1.38), math.hypot(dx, dy)
        def ring(R, z0, z1, c):
            if o <= R: s.V[i, j, z0:z1] = c
        ring(5.6, 0, 1, GD); ring(5.6, 1, 4, G); ring(5.0, 4, 22, G)
        if o > 4.4 and o <= 5.0 and min(ax, ay) > 1.6 and min(ax, ay) < 2.6: s.V[i, j, 4:21] = idx('wall', 3)   # 转角壁柱的阴影
        ring(5.6, 21, 22, GD)
        if o > 4 and o <= 5.6 and min(ax, ay) < 1:          # 四面开窗
            for z in range(2, 21):
                if z % 5 in (2, 3): s.V[i, j, z] = pane(i, j, z)
        ring(4.0, 22, 25, G)
        if 3 < o <= 4 and min(ax, ay) < 1: s.V[i, j, 23] = pane(i, j, z=23)
        if r <= 6: s.V[i, j, 25] = GD
        if 5 < r <= 6: s.V[i, j, 26] = idx('metal', 5)      # 观测平台栏杆
        if r <= 4.8: s.V[i, j, 26:28] = M
        q = 4.8 ** 2 - r * r
        if q > 0:
            for z in range(28, 28 + round(math.sqrt(q))): s.V[i, j, z] = idx('metal', 5) if -0.9 < dx < 0.9 and dy < 0 and z > 28 else M
    for dx, dy in ((0, -1), (0, 1), (1, 0), (-1, 0)):       # 小阳台
        for a in (-1, 0):
            x = cx + (a if dx == 0 else (5 if dx > 0 else -6)); y = cy + (a if dy == 0 else (5 if dy > 0 else -6))
            s.put(x, y, 16, GD); s.put(x, y, 17, idx('metal', 5))
    s.box(cx - 1, cx + 1, cy - 6, cy - 4, 1, 4, C('bronze'))
    return save(cp, s, 'observatory', '清华天文台', osm_id=osm)


# ================================================================ 工字厅

def gongzi_hall(cp):
    """一组灰砖灰瓦的老院子：南面是红柱大门和一对石狮子，中间是“工”字形的正厅"""
    H = -4
    ids = [f'way/{n}' for n in (659826161, *range(1059165153, 1059165168))]
    polys = {i: cp.poly(i, H) for i in ids}
    s = Scene.around(polys.values(), 16, 9)
    RED, WOOD = idx('brick', 0), idx('wood', 0)
    gate = 'way/1059165167'
    def st(t, L, h, e, x, y):
        a, w = bays(t, L, 4)
        if h == 4: return idx('decor', 5) if int(t) % 3 == 0 else idx('roof_metal', 3)            # 檐下彩画
        if L > 14 and faces(e, 0, -1):                                          # 朝南的一面：红柱和木格窗
            return RED if a > w / 2 - 0.6 else (WOOD if h == 0 or int(t) % 2 else C('window_dark')) if a > 0.9 else idx('wood', 1) if h < 3 else C('window_dark')
        return pane(x, y, h) if a < 1 and h in (1, 2) and L > 10 else grey(x, y, h)
    for i, poly in polys.items():
        p = s.plan(poly)
        block(s, p, 6, st)
        roof(s, p, 6, lambda d: d * 0.55 + 0.05 * d * d if d < 6 else 5.1, 'tile_slate', eave=1.4)
        ridge = p.mask & (p.dist > np.maximum.reduce([np.roll(p.dist, 1, 0), np.roll(p.dist, -1, 0)]) - 0.01)
        ridge |= p.mask & (p.dist > np.maximum.reduce([np.roll(p.dist, 1, 1), np.roll(p.dist, -1, 1)]) - 0.01)
        for a, b in s.cells(ridge & (p.dist > 2.5)):
            z = int(s.V[a, b].nonzero()[0].max()); s.V[a, b, z] = C('tile_slate_dk')
    # 大门：正中三间敞开，红柱；两侧斜出的影壁墙和一对石狮子
    xs = [q[0] for q in polys[gate]]; ys = [q[1] for q in polys[gate]]
    gx, gy0, gy1 = round((min(xs) + max(xs)) / 2), round(min(ys)), round(max(ys))
    s.box(gx - 6, gx + 6, gy0, gy1 + 1, 1, 5, 0)
    s.box(gx - 6, gx + 6, gy0 - 1, gy1 + 1, 0, 1, idx('paving', 3))
    s.box(gx - 6, gx + 6, gy1 - 4, gy1 - 3, 1, 5, lambda x, y, z: None if abs(x + 0.5 - gx) < 2 else RED if z < 4 else idx('decor', 5))
    for x in (gx - 6, gx - 3, gx + 2, gx + 5): s.box(x, x + 1, gy0, gy0 + 1, 1, 5, RED)
    s.box(gx - 6, gx + 6, gy0, gy0 + 1, 4, 6, lambda x, y, z: idx('roof_metal', 3) if x % 2 else idx('decor', 0))
    for side in (-1, 1):
        for k in range(7):
            x = gx + side * (8 + k) - (side < 0); y = gy0 - 1 - k // 2
            s.box(x, x + 1, y - 1, y + 1, 0, 5, grey); s.box(x, x + 1, y - 2, y + 2, 5, 6, C('tile_slate'))
        x = gx + side * 5 - 1; y = gy0 - 6
        s.box(x, x + 2, y - 1, y + 2, 0, 2, WHITE2); s.box(x, x + 2, y, y + 2, 2, 4, idx('stone', 6)); s.box(x, x + 2, y - 1, y + 1, 3, 5, idx('stone', 6))
    return save(cp, s, 'gongzi-hall', '工字厅', heading=H, osm_id=ids[0])


# ================================================================ 主楼

MAIN = -2


def skyway(s, poly):
    """过街楼：底下架空走人走车，上面两层"""
    S, GL = C('stone_warm'), WHITE2
    p = s.plan(poly)
    free = lambda i, j: s.V[i, j, 6] == 0
    for i, j in s.cells(p.mask):
        if not free(i, j): continue
        t, L = p.t[i, j], p.edges[p.edge[i, j]]['L']
        s.V[i, j, 0] = PAVE
        s.V[i, j, 5], s.V[i, j, 14] = S, idx('wall', 6)
        if p.wall[i, j]:
            for z in range(5, 16):
                s.V[i, j, z] = GL if z in (5, 15) else pane(i, j, z) if int(t) % 4 in (1, 2) and z in (7, 8, 11, 12) else S
            if L > 15 and int(t) % 9 == 4: s.V[i, j, 1:5] = S


def main_building(cp):
    """中央主楼：中间 10 层、顶层是通高玻璃，两边 9 层，端部凸出；底层白色柱廊和大台阶，东西各有过街楼"""
    osm = 'way/79699845'
    S, SD, GL = C('stone_warm'), idx('stone', 4), WHITE2
    s = Scene(374, -252, 530, -150, 52)
    def grid(top):
        def st(t, L, h, e, x, y):
            z = h + 1
            edge = min(t, L - t)
            if z >= top - 1: return GL
            if z == 1: return idx('stone', 6)
            c, _ = bays(t, L, 4)
            if edge > 1.2 and c < 1.05 and z % 4 in (2, 3): return pane(x, y, z)
            return SD if z % 4 == 1 and noise(int(t) // 4, z) < 0.15 else S
        return st
    parts = [(rect(399, -233, 420, -196), 38), (rect(486, -233, 507, -196), 38),
             (rect(419, -229, 430, -207), 37), (rect(476, -229, 487, -207), 37), (rect(428, -231, 478, -206), 42)]
    for r, top in parts:
        p = s.plan(r)
        s.V[p.mask, 1:] = 0
        block(s, p, top, grid(top)); flat(s, p, top - 2)
    # 顶层玻璃大厅和出挑的檐口
    p = s.plan(rect(428, -231, 478, -206))
    s.walls(p, 37, 43, lambda t, L, h, e, x, y: S if bays(t, L, 4)[0] > 1.5 or h == 0 else C('glass_mid') if h % 4 else idx('metal', 3), lining=C('shade'))
    s.fill((p.dist > -1.5) & (p.dist < 2), 43, 44, GL); s.fill(p.mask & (p.dist >= 1), 43, 44, idx('wall', 6))
    s.box(438, 470, -222, -212, 44, 47, S); s.box(438, 470, -222, -212, 47, 48, GL)
    for x0 in (404, 491): s.box(x0, x0 + 11, -215, -205, 37, 40, S)
    # 北面的半圆报告厅
    drum = [(434, -207)] + [(453.5 + 19.5 * math.cos(math.radians(a)), -174 + 19.5 * math.sin(math.radians(a))) for a in range(180, -1, -15)] + [(473, -207)]
    d = s.plan(drum)
    m = d.mask & (s.V[:, :, 2] == 0)
    s.fill(m, 0, 1, PAVE)
    for i, j in s.cells(d.wall & m):
        for z in range(1, 16): s.V[i, j, z] = GL if z == 15 else pane(i, j, z) if 4 <= z <= 11 and int(d.t[i, j] + i) % 4 == 0 else S
    s.fill(m & (d.dist > 0.9), 14, 15, idx('wall', 6))
    # 底层白色柱廊
    x0, x1, y0, y1 = 419, 488, -241, -230
    s.box(x0, x1, y0, y1, 0, 2, idx('paving', 3))
    s.box(x0, x1, y0, -231, 2, 7, 0)
    s.box(x0, x1, y0, -229, 7, 9, lambda x, y, z: WHITE if z == 7 or x in (x0, x1 - 1) or y == y0 else idx('wall', 6) if z == 7 else None)
    for k in range(13):
        x = x0 + 1 + round(k * (x1 - x0 - 4) / 12)
        s.box(x, x + 2, y0 + 1, y0 + 3, 2, 7, WHITE)
    s.box(430, 477, -232, -231, 2, 7, lambda x, y, z: S if x % 6 == 0 else C('bronze') if z == 6 else C('glass_mid') if x % 6 != 3 else idx('metal', 3))
    s.box(450, 457, -232, -231, 2, 6, C('window_dark'))
    for k, z in enumerate((1, 0)):                          # 大台阶
        s.box(x0 + 6, x1 - 6, y0 - 3 * (k + 1), y0 - 3 * k, 0, z + 1, idx('stone', 6))
    for osm_link in ('way/79699857', 'way/79699868'):
        skyway(s, cp.poly(osm_link, MAIN))
    return save(cp, s, 'main-building', '主楼', heading=MAIN, osm_id=osm)


def main_wing(cp, lid, name, osm, floors, link=None):
    """东、西主楼和配楼：通高壁柱夹竖窗，白色檐口，顶上再收一层"""
    poly = cp.poly(osm, MAIN)
    link = cp.poly(link, MAIN) if link else None
    s = Scene.around([poly, link or poly], 30, 3)
    S, GL = C('stone_warm'), WHITE2
    p = s.plan(poly)
    top = 2 + floors * 4
    def st(t, L, h, e, x, y):
        z = h + 1; edge = min(t, L - t)
        if z in (top - 1, 6): return GL
        if z == 1: return idx('stone', 6)
        c, w = bays(t, L, 4)
        if edge < 1.5: return S
        if z < 6: return pane(x, y, z) if c < 1.05 and z in (2, 3, 4) else S
        if z >= top - 5: return pane(x, y, z) if c < 1.05 and z in (top - 4, top - 3) else GL if z == top - 5 else S
        if c < 1.05: return idx('metal', 5) if (z - 6) % 4 == 0 else pane(x, y, z)
        return WHITE2 if c > w / 2 - 0.5 else S
    block(s, p, top, st); flat(s, p, top - 2)
    s.fill((p.dist > -1.2) & (p.dist < 0), top - 1, top, GL)
    s.fill(p.mask & (p.dist > 7), top - 1, top + 2, S)
    if link: skyway(s, link)
    return save(cp, s, lid, name, heading=MAIN, osm_id=osm)


# ================================================================ 新清华学堂

def concert_hall(cp):
    """新清华学堂、校史馆、蒙民伟音乐厅：红色陶板；大鼓形体量上大下小，一圈菱形窗，下部锯齿形玻璃带，金色门厅"""
    H = -3.5
    ids = ('way/158112141', 'way/226671389', 'way/226671400')
    s = Scene(80, -286, 240, -160, 36)
    T, TD, GOLD = C('terracotta'), C('terracotta_dk'), idx('decor', 0)
    def cot(x, y, z):
        return TD if noise((x + y) // 3, z // 2, 3) < 0.25 else T
    # 校史馆、音乐厅和后台：陶板横条，稀疏的竖窗
    def st(t, L, h, e, x, y):
        z = h + 1
        if z < 5: return pane(x, y, z) if bays(t, L, 6)[0] < 2 and z > 1 and min(t, L - t) > 2 else cot(x, y, z)
        return TD if z % 2 == 0 and 6 < z < 12 and min(t, L - t) > 3 else pane(x, y, z) if int(t) % 9 == 4 and 6 < z < 12 else cot(x, y, z)
    for poly, top in ((cp.poly(ids[1], H), 15), (cp.poly(ids[2], H), 13), (rect(189, -257, 236, -192), 18), (rect(189, -269, 224, -256), 14)):
        p = s.plan(poly); s.V[p.mask, 1:] = 0
        block(s, p, top, st); flat(s, p, top - 2, C('roof_white'))
    for x in (152, 168, 184, 200, 216): s.box(x, x + 8, -188, -178, 13, 18, lambda x, y, z: C('roof_blue') if z == 17 else C('terracotta') if (x % 8 in (0, 7) or y in (-188, -179)) else None)
    s.box(206, 228, -247, -211, 16, 19, lambda x, y, z: C('roof_white') if y % 4 == 0 else C('roof_blue') if z < 18 else None)   # 百叶屋面
    # 大鼓：中心 (185.5, -230)，底半径 31，往上张开到 35
    cx, cy, R0, R1, TOP = 185.5, -230.0, 31.0, 34.8, 22
    N = 30                                                   # 一圈菱形窗的个数
    for i, j in np.ndindex(s.V.shape[:2]):
        x, y = i + s.x0 + 0.5, j + s.y0 + 0.5
        if x > 206: continue
        dx, dy = x - cx, y - cy
        r = math.hypot(dx, dy)
        if r > R1 + 1: continue
        s.V[i, j, 1:] = 0
        s.V[i, j, 0] = PAVE
        ang = math.atan2(dy, dx) / (2 * math.pi) * N
        u = abs(ang % 1 - 0.5) * 2                           # 0 = 窗中线，1 = 两窗之间
        for z in range(1, TOP + 1):
            R = R0 + round((R1 - R0) * z / TOP)              # 每隔几层往外挑一格
            if r > R or r < R - 1.6 and z != TOP - 2: continue
            if r < R - 1.6: s.V[i, j, z] = C('roof_white'); continue
            c = cot(int(ang * 2), 0, z)
            if u < 0.62 * (1 - abs(z - 14.5) / 4.6): c = pane(int(ang), 1, 0, 0.45)     # 菱形窗
            if 5 <= z <= 7 and u < (z - 4) / 3.2: c = C('glass_mid')                   # 锯齿形玻璃带
            if z == 8: c = C('glass_mid')
            s.V[i, j, z] = c
        if r < 23 and x < 206:                               # 观众厅和舞台高出的部分
            s.V[i, j, TOP - 2:TOP + 4] = [T] * 5 + [C('roof_white')] if r > 21.8 else [0] * 5 + [C('roof_white')]
    s.box(196, 206, -250, -210, 1, TOP + 3, lambda x, y, z: T if x == 205 or y in (-250, -211) else None)
    s.box(196, 206, -250, -210, TOP + 3, TOP + 4, C('roof_white'))
    # 朝西的金色门厅和大台阶
    s.box(149, 160, -239, -221, 1, 9, 0)
    s.box(149, 160, -239, -221, 7, 9, GOLD); s.box(149, 160, -239, -237, 3, 7, GOLD); s.box(149, 160, -223, -221, 3, 7, GOLD)
    s.box(157, 158, -237, -223, 3, 7, lambda x, y, z: GOLD if y % 5 == 0 or z == 6 else idx('window_lit', 1))
    s.box(147, 160, -243, -217, 0, 3, idx('paving', 3))
    for k in range(3): s.box(147 - 3 * (k + 1), 147 - 3 * k, -243, -217, 0, 3 - k, idx('paving', 1 if k % 2 else 3))
    for y in (-250, -243, -217, -210):                       # 陶板灯柱
        s.box(139, 141, y - 1, y + 1, 0, 7, T); s.box(139, 141, y - 1, y + 1, 7, 9, idx('lamp', 0))
    return save(cp, s, 'xin-xuetang', '新清华学堂、校史馆、音乐厅', heading=H, osm_id=ids[0])


# ================================================================ 艺术博物馆

def art_museum(cp):
    """粉色和米色石材横条纹；二层以上的大盒子往东挑出，架在两排条纹圆柱上，南面高窗前是一片片石墙"""
    H, osm = -1.8, 'way/451335313'
    s = Scene(638, -248, 802, -178, 30)
    A, B = C('museum'), C('museum_dk')
    X0, X1, Y0, Y1 = 642, 797, -242, -184
    LOW, TOP = 10, 23
    stripe = lambda x, y, z: B if (z + (noise((x + y) // 7, z) < 0.3)) % 2 else A
    s.box(X0, X1, Y0, Y1, 0, 1, idx('paving', 3))
    # 底层：西半部是实墙，东端退进去，露出圆柱
    base = s.plan([(X0, Y0), (706, Y0), (706, Y0 + 9), (764, Y0 + 9), (764, Y0 + 20), (752, Y0 + 20), (752, Y1 - 20), (764, Y1 - 20), (764, Y1 - 8), (740, Y1 - 8), (740, Y1), (X0, Y1)])
    def lower(t, L, h, e, x, y):
        z = h + 1
        if e['n'][1] < -0.5 and 706 <= x < 752: return C('bronze') if x % 5 == 0 or z == 5 else C('glass_mid')
        if z == LOW - 1: return C('glass_dark')
        return stripe(x, y, z)
    s.walls(base, 1, LOW, lower, lining=C('shade'))
    # 上部：E 形的大盒子，东端分成两支
    box = s.plan([(X0, Y0), (X1, Y0), (X1, -215), (752, -215), (752, -206), (X1, -206), (X1, Y1), (X0, Y1)])
    s.fill(box.mask, LOW, LOW + 1, C('museum_dk'))
    def upper(t, L, h, e, x, y):
        z = LOW + h
        if e['n'][1] < -0.5 and y < -238 and 648 <= x < 776:            # 南面：窗带前面竖着一片片石墙
            if z >= TOP - 3: return stripe(x, y, z)
            if (x - 648) % 8 < 5 and z < TOP - 5: return stripe(x, y, z)
            return C('glass_dark') if (x - 648) % 8 != 6 else C('window_dark')
        if e['n'][1] > 0.5 and y > -188 and x % 12 == 5 and 13 < z < 19: return pane(x, y, z)
        return stripe(x, y, z)
    s.walls(box, LOW, TOP, upper, lining=C('shade'))
    flat(s, box, TOP - 1, idx('paving', 1))
    for x in range(652, 792, 9):                            # 屋面：天窗和设备
        for y in range(-237, -188, 8):
            if 748 < x and -222 < y < -200: continue
            s.box(x, x + 3, y, y + 2, TOP, TOP + 1, idx('wall', 6))
    for x in (684, 717, 749, 781):
        for y in (-231, -203): s.box(x, x + 9, y, y + 9, TOP, TOP + 2, lambda x, y, z: C('roof_white') if z == TOP + 1 and x % 3 == 0 else C('glass_mid'))
    # 条纹圆柱
    cols = [(x, y) for x in range(710, 796, 8) for y in (Y0 + 1,)] + [(794, y) for y in (-233, -225, -217, -204, -196)] + [(x, Y1 - 3) for x in range(745, 796, 8)] + [(772, -217), (782, -217), (772, -205), (782, -205)]
    for x, y in cols:
        s.box(x, x + 2, y, y + 2, 1, LOW, lambda x, y, z: C('shade') if z == LOW - 1 else B if z % 2 else A)
    for k, y in enumerate((-233, -231, -229, -227)): s.put(X1 - 1, y, 18, idx('metal', 2))
    return save(cp, s, 'art-museum', '清华大学艺术博物馆', heading=H, osm_id=osm)


def build():
    cp = Campus(SCHOOL)
    return [
        second_gate(cp), tsinghua_xuetang(cp), science_hall(cp),
        brick_hall(cp, 'teaching-1', '第一教学楼', 'way/79701306', 3, -2.5), brick_hall(cp, 'teaching-2', '第二教学楼', 'way/79701309', 3, -3),
        brick_hall(cp, 'hydraulics-hall', '新水利馆', 'way/85379557', 4, -3), west_lecture_hall(cp),
        brick_hall(cp, 'tongfang-hall', '同方部', 'way/226633636', 1, -4.5, fh=5, wall=grey, tile='tile_xuetang', k=0.8),
        brick_hall(cp, 'gate-office-west', '本科招生办公室', 'way/937833951', 1, -3.5, wall=grey), brick_hall(cp, 'gate-office-east', '研究生招生办公室', 'way/937833952', 1, 0, wall=grey),
        library_old(cp), library_yifu(cp), library_north(cp),
        west_gym(cp), observatory(cp), gongzi_hall(cp),
        main_building(cp),
        main_wing(cp, 'main-west', '西主楼', 'way/79699846', 5), main_wing(cp, 'main-east', '东主楼', 'way/84653294', 5),
        main_wing(cp, 'annex-west', '西配楼', 'way/743595593', 4, link='way/743595592'), main_wing(cp, 'annex-east', '东配楼', 'way/84653292', 4, link='way/79699858'),
        concert_hall(cp), art_museum(cp),
    ]
