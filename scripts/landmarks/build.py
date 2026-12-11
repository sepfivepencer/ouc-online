"""Build the Tsinghua Grand Auditorium + front lawn as voxels (1 voxel = 1 m).
Local vox axes: X = east, Y = north, Z = up. Front of every model faces -Y."""
import numpy as np
from palette import idx

rng = np.random.default_rng(1920)

def pick(key, shades, p=None):
    return idx(key, int(rng.choice(shades, p=p)))

# ------------------------------------------------------------------ auditorium
def build_auditorium():
    SX, SY, SZ = 40, 54, 34
    V = np.zeros((SX, SY, SZ), np.uint8)
    cx, cy = 19.5, 30.5            # dome centre (main block y 16..45)

    def box(x0, x1, y0, y1, z0, z1, f):
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                for z in range(z0, z1 + 1):
                    V[x, y, z] = f(x, y, z) if callable(f) else f

    brick = lambda x, y, z: pick("brick", [0, 1, 2, 3], [0.55, 0.2, 0.2, 0.05])
    stone = idx("stone")
    stone_d = idx("stone", 2)

    # podium (1 m) under whole footprint + front step
    box(10, 29, 1, 15, 0, 0, stone_d)      # under portico + entrance hall
    box(0, 39, 16, 53, 0, 0, stone_d)

    # --- main block 30x30, walls z1..14, with 4 corner stair towers
    def hollow_walls(x0, x1, y0, y1, z0, z1, mat):
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                if x in (x0, x1) or y in (y0, y1):
                    for z in range(z0, z1 + 1):
                        V[x, y, z] = mat(x, y, z) if callable(mat) else mat
    hollow_walls(5, 34, 16, 45, 1, 14, brick)
    box(5, 34, 16, 45, 14, 14, idx("wall", 2))           # flat roof deck (grey)
    hollow_walls(4, 35, 15, 46, 15, 15, stone)            # white cornice, 2 m deep
    hollow_walls(5, 34, 16, 45, 15, 15, stone)
    for (tx, ty) in [(4, 15), (30, 15), (4, 41), (30, 41)]:   # corner towers 6x6
        hollow_walls(tx, tx + 5, ty, ty + 5, 1, 16, brick)
        box(tx, tx + 5, ty, ty + 5, 17, 17, stone)
        box(tx + 1, tx + 4, ty + 1, ty + 4, 16, 16, idx("wall", 2))
    # stone quoins (white corners) on towers
    for (tx, ty) in [(4, 15), (30, 15), (4, 41), (30, 41)]:
        for (qx, qy) in [(tx, ty), (tx + 5, ty), (tx, ty + 5), (tx + 5, ty + 5)]:
            for z in range(1, 17, 2):
                V[qx, qy, z] = stone

    # --- wings: entrance hall (S), stage wing (N), side wings (E/W)
    def wing(x0, x1, y0, y1, h, axis):
        hollow_walls(x0, x1, y0, y1, 1, h, brick)
        # segmental barrel vault, rise 3, spanning the short direction
        span = (x1 - x0) if axis == "y" else (y1 - y0)
        r = (span / 2) ** 2 / 6 + 1.5          # radius giving ~3 m rise
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                d = (x - (x0 + x1) / 2) if axis == "y" else (y - (y0 + y1) / 2)
                top = h + int(round(np.sqrt(max(r * r - d * d, 0)) - (r - 3)))
                for z in range(h + 1, top + 1):
                    V[x, y, z] = idx("roof_metal", 2) if z == top else idx("wall", 2)
        hollow_walls(x0, x1, y0, y1, h, h, stone)
    wing(10, 29, 8, 15, 12, "y")     # entrance hall (vault runs N-S)
    wing(10, 29, 46, 53, 12, "y")    # stage / dressing rooms
    wing(0, 4, 22, 39, 11, "x")      # west wing
    wing(35, 39, 22, 39, 11, "x")    # east wing

    # --- portico: 4 Ionic columns, entablature, pediment, steps
    box(10, 29, 1, 2, 0, 0, stone)               # front steps
    box(11, 28, 3, 7, 1, 1, stone_d)             # portico floor
    for x in (12, 17, 22, 27):
        for z in range(2, 10):
            V[x, 4, z] = stone
        V[x, 4, 10] = idx("stone", 1)            # capital
    box(11, 28, 3, 7, 11, 12, stone)             # entablature
    for z in range(13, 18):                       # pediment (gable) over portico
        half = 9.0 - (z - 12) * 9.0 / 5.0
        for x in range(11, 29):
            if abs(x + 0.5 - 20) <= half + 0.01:
                for y in range(3, 8):
                    V[x, y, z] = stone if y == 3 else idx("roof_metal", 2)
    # gold plaque "人文日新" on the frieze, front face
    for x in range(17, 23):
        V[x, 3, 12] = idx("decor")
    # main door (wood) in entrance hall front wall
    box(17, 22, 8, 8, 1, 6, idx("wood"))

    # --- windows: tall arched windows, lit at night in the hall
    def window_col(x, y, z0, z1, lit):
        m = idx("window_lit") if lit else idx("glass")
        for z in range(z0, z1 + 1):
            V[x, y, z] = m
    # main block side walls (east/west faces) between towers: x=5 / x=34, y 21..40 are behind wings -> upper windows
    for y in (24, 25, 29, 30, 34, 35):  # pairs = 2 m wide windows
        for x in (5, 34):
            window_col(x, y, 12, 13, True)          # clerestory above the wings
    for x in (0, 4):
        pass
    for y in (24, 28, 32, 36):                     # wing windows (outer faces)
        window_col(0, y, 3, 8, y % 8 == 0)
        window_col(39, y, 3, 8, y % 8 == 0)
    for x in (12, 16, 23, 27):                     # entrance hall upper windows (behind portico)
        window_col(x, 8, 8, 10, True)
    for x in (12, 16, 23, 27):                     # north wing
        window_col(x, 53, 3, 8, x in (16, 23))
    for y in (10, 13):                             # entrance hall side walls
        window_col(10, y, 4, 8, False); window_col(29, y, 4, 8, False)
        window_col(10, y + 38, 4, 8, False); window_col(29, y + 38, 4, 8, False)
    for (tx, ty) in [(4, 15), (30, 15), (4, 41), (30, 41)]:  # tower slit windows
        for z in (4, 5, 9, 10):
            V[tx + 2, ty if ty == 15 else ty + 5, z] = idx("glass")
            V[tx + 3, ty if ty == 15 else ty + 5, z] = idx("glass")
    for x in range(10, 30):                        # main block front/back walls above wings
        if x in (14, 15, 24, 25):
            V[x, 16, 13] = idx("window_lit"); V[x, 45, 13] = idx("window_lit")

    # --- octagonal drum z15..20 + hemispherical copper dome, centre z=20, R=10
    Ri = 10.6
    for x in range(SX):
        for y in range(SY):
            dx, dy = x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5)
            inside = abs(dx) <= Ri and abs(dy) <= Ri and abs(dx) + abs(dy) <= Ri * 1.414
            inner = abs(dx) <= Ri - 1 and abs(dy) <= Ri - 1 and abs(dx) + abs(dy) <= (Ri - 1) * 1.414
            if inside and not inner:
                for z in range(16, 21):
                    V[x, y, z] = stone if z in (16, 20) else brick(x, y, z)
                # small round-ish windows at mid height on the 8 faces
                ang = (np.degrees(np.arctan2(dy, dx)) + 360) % 45
                if ang < 4 or ang > 41:                 # centre of each octagon face
                    V[x, y, 18] = V[x, y, 17] = idx("window_lit")
    R, zc = 10.4, 20
    for x in range(SX):
        for y in range(SY):
            for z in range(zc, SZ):
                dx, dy, dz = x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5), z + 0.5 - zc
                d = np.sqrt(dx * dx + dy * dy + dz * dz)
                if R - 1.6 <= d <= R:
                    ang = (np.degrees(np.arctan2(dy, dx)) + 360) % 45
                    rib = ang < 4 or ang > 41
                    V[x, y, z] = idx("roof_metal", 1) if rib else pick("roof_metal", [0, 2], [0.85, 0.15])
    # finial
    for x in (19, 20):
        for y in (30, 31):
            V[x, y, 31] = idx("roof_metal", 1)
            V[x, y, 32] = idx("decor")
    return V

# ------------------------------------------------------------------ lawn
def build_lawn():
    SX, SY, SZ = 72, 150, 10
    V = np.zeros((SX, SY, SZ), np.uint8)
    road = lambda: pick("road", [0, 1, 2], [0.7, 0.15, 0.15])
    for x in range(SX):
        for y in range(SY):
            if x <= 5 or x >= 66 or y <= 5 or y >= 144:
                V[x, y, 0] = road()
            elif x <= 7 or x >= 64 or y <= 7 or y >= 142:
                V[x, y, 0] = pick("paving", [0, 1, 2], [0.6, 0.2, 0.2])
            else:   # grass with mowing stripes every 4 m
                stripe = (y // 4) % 2
                V[x, y, 0] = pick("grass", [0, 2] if stripe else [1, 0], [0.8, 0.2])
    # lane markings on the roads (white dashes)
    for y in range(0, SY, 6):
        for x in (2, 69):
            if y + 2 < SY: V[x, y, 0] = V[x, y + 1, 0] = idx("paving", 3)
    # trees along both long edges of the lawn, every 10 m
    def tree(x, y, h=4, r=2.6):
        for z in range(1, h + 1):
            V[x, y, z] = idx("trunk")
        c = h + 2
        for xx in range(x - 3, x + 4):
            for yy in range(y - 3, y + 4):
                for zz in range(h, min(SZ, c + 4)):
                    if 0 <= xx < SX and 0 <= yy < SY and V[xx, yy, zz] == 0:
                        if (xx - x) ** 2 + (yy - y) ** 2 + ((zz - c) * 1.15) ** 2 <= r * r:
                            V[xx, yy, zz] = pick("foliage", [0, 1, 2, 3], [0.5, 0.2, 0.2, 0.1])
    for y in range(14, 138, 10):
        tree(10, y); tree(61, y)
    # lamp posts on the sidewalks, every 20 m
    for y in range(18, 140, 20):
        for x in (7, 64):
            for z in range(1, 5):
                V[x, y, z] = idx("metal")
            V[x, y, 5] = idx("lamp")
    # sundial (日晷) at the south end of the lawn, on axis
    cx, cy = 35.5, 16.5
    for x in range(31, 41):
        for y in range(12, 22):
            d = np.hypot(x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5))
            if d <= 4.2:
                V[x, y, 0] = idx("paving", 3)          # round paved base
            if d <= 2.2:
                V[x, y, 1] = idx("stone", 2)            # plinth
    for z in (2, 3):
        V[35, 16, z] = V[36, 16, z] = V[35, 17, z] = V[36, 17, z] = idx("stone")
    for x in range(34, 38):                             # tilted dial plate
        for y in range(15, 19):
            V[x, y, 4 if y < 17 else 5] = idx("stone", 1)
    V[35, 17, 6] = idx("metal")                         # gnomon
    return V

if __name__ == "__main__":
    a, l = build_auditorium(), build_lawn()
    print("auditorium", a.shape, (a > 0).sum(), "lawn", l.shape, (l > 0).sum())
