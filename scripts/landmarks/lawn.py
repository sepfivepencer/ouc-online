"""大礼堂前的草坪和日晷（1 格 = 1 米；X 东，Y 北，Z 上）。礼堂本身在 tsinghua.py。"""
import numpy as np
from palette import idx

rng = np.random.default_rng(1920)

def pick(key, shades, p=None):
    return idx(key, int(rng.choice(shades, p=p)))

def build_lawn():
    SX, SY, SZ = 72, 150, 10
    V = np.zeros((SX, SY, SZ), np.uint8)
    walk = lambda: pick("paving", [0, 1, 2], [0.6, 0.2, 0.2])
    for x in range(SX):
        for y in range(SY):
            if x <= 7 or x >= 64 or y <= 7 or y >= 116:      # 两侧步道、礼堂前的小广场
                V[x, y, 0] = walk()
            else:   # 草坪，每 4 米一道修剪纹
                stripe = (y // 4) % 2
                V[x, y, 0] = pick("grass", [0, 2] if stripe else [1, 0], [0.8, 0.2])
    # 草坪两侧的行道树，间隔 10 米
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
    for y in range(14, 112, 10):
        tree(10, y); tree(61, y)
    # 步道上的路灯，间隔 20 米
    for y in range(18, 140, 20):
        for x in (7, 64):
            for z in range(1, 5):
                V[x, y, z] = idx("metal")
            V[x, y, 5] = idx("lamp")
    # 草坪南端正中的日晷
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
