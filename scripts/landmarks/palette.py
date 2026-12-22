"""Shared gtaschool.tech voxel palette: each range of color indices = one block type."""
import colorsys

# (start, end, key, zh, base_rgb, three.js material props)
RANGES = [
    (1,   15,  "grass",      "草地/地面",       (0x5d, 0x9e, 0x3a), dict(roughness=0.95, metalness=0.0)),
    (16,  31,  "paving",     "铺装/人行道",     (0xb8, 0xb2, 0xa6), dict(roughness=0.9,  metalness=0.0)),
    (32,  47,  "road",       "车行道/沥青",     (0x4a, 0x4d, 0x52), dict(roughness=0.95, metalness=0.0)),
    (48,  63,  "brick",      "砖墙",           (0x9c, 0x45, 0x32), dict(roughness=0.85, metalness=0.0)),
    (64,  79,  "stone",      "石材/白色线脚/汉白玉", (0xe8, 0xe4, 0xda), dict(roughness=0.6, metalness=0.0)),
    (80,  95,  "wall",       "普通墙面/混凝土",  (0xd6, 0xd3, 0xcc), dict(roughness=0.8,  metalness=0.05)),
    (96,  111, "roof_tile",  "瓦屋顶",          (0xb9, 0x1c, 0x1c), dict(roughness=0.65, metalness=0.05)),
    (112, 127, "roof_metal", "金属屋顶/铜绿穹顶", (0x5f, 0x9e, 0x8a), dict(roughness=0.45, metalness=0.55)),
    (128, 143, "glass",      "玻璃(不发光)",     (0x38, 0xbd, 0xf8), dict(roughness=0.15, metalness=0.7, transparent=True, opacity=0.78)),
    (144, 159, "window_lit", "夜间发光窗户",     (0x4a, 0x6a, 0x8a), dict(roughness=0.3, metalness=0.2, emissive=0xffd27a, emissiveIntensityNight=1.6)),
    (160, 175, "wood",       "木材/门",         (0x7a, 0x4a, 0x2a), dict(roughness=0.8,  metalness=0.0)),
    (176, 191, "metal",      "深色金属/栏杆/灯杆", (0x3a, 0x3d, 0x42), dict(roughness=0.4,  metalness=0.8)),
    (192, 207, "foliage",    "树冠/绿篱",        (0x3f, 0x7a, 0x2e), dict(roughness=0.9,  metalness=0.0)),
    (208, 223, "trunk",      "树干/泥土",        (0x6b, 0x4a, 0x30), dict(roughness=0.95, metalness=0.0)),
    (224, 239, "water",      "水面",            (0x3a, 0x7c, 0xb8), dict(roughness=0.1,  metalness=0.3, transparent=True, opacity=0.85)),
    (240, 247, "lamp",       "灯具(夜间发光)",    (0xff, 0xf1, 0xc4), dict(roughness=0.3, metalness=0.0, emissive=0xfff1c4, emissiveIntensityNight=2.0)),
    (248, 255, "decor",      "装饰/金色匾额/标识", (0xc9, 0xa2, 0x3a), dict(roughness=0.35, metalness=0.75)),
]

def _ramp(base, n):
    """n shades: index 0 = base, then alternating lighter/darker variants."""
    r, g, b = [c / 255 for c in base]
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    out = []
    steps = [0, +0.05, -0.05, +0.09, -0.09, +0.13, -0.13, +0.17, -0.17, +0.21, -0.21, +0.25, -0.25, +0.29, -0.29, +0.33]
    for i in range(n):
        ll = min(0.97, max(0.03, l + steps[i]))
        rr, gg, bb = colorsys.hls_to_rgb(h, ll, s)
        out.append((round(rr * 255), round(gg * 255), round(bb * 255), 255))
    return out

# 固定颜色：借用各分段里靠后的编号，给真实建筑常见、而主色渐变里没有的材料用。
# 名字 -> (分段, 段内第几个, 颜色)
SPECIALS = {
    # 中国海洋大学西海岸校区
    "granite_yellow":   ("stone", 9,  (0xe9, 0xd6, 0xa8)),   # 黄色石材外墙
    "granite_cream":    ("stone", 10, (0xf4, 0xe8, 0xc8)),   # 浅黄线脚
    "granite_pink":     ("stone", 11, (0xdc, 0xc2, 0xb8)),   # 粉色花岗岩
    "granite_pink_lt":  ("stone", 12, (0xea, 0xd8, 0xd0)),
    "granite_grey":     ("stone", 13, (0xc8, 0xca, 0xcc)),   # 学习综合体灰色石材
    "granite_grey_dk":  ("stone", 14, (0xa2, 0xa5, 0xa9)),
    "granite_taupe":    ("stone", 15, (0xa0, 0x8e, 0x80)),   # 灰褐色基座
    "plaster_yellow":   ("wall", 9,   (0xec, 0xd6, 0xa0)),
    "plaster_cream":    ("wall", 11,  (0xf6, 0xe8, 0xc0)),
    "brick_maroon":     ("brick", 15, (0x80, 0x4a, 0x42)),
    "tile_ouc":         ("roof_tile", 8, (0xc4, 0x5c, 0x4a)),  # 红瓦
    "tile_ouc_dk":      ("roof_tile", 9, (0xb0, 0x4c, 0x3e)),
    # 清华大学
    "stone_warm":       ("wall", 13,  (0xea, 0xe0, 0xca)),   # 主楼浅黄面砖
    "terracotta":       ("wall", 5,   (0xd0, 0x82, 0x6c)),   # 新清华学堂陶板
    "terracotta_dk":    ("wall", 7,   (0xc0, 0x72, 0x5e)),
    "museum":           ("stone", 5,  (0xe2, 0xc4, 0xb0)),   # 艺术博物馆的条纹石材
    "museum_dk":        ("stone", 7,  (0xca, 0xa2, 0x8e)),
    "brick_red":        ("brick", 10, (0xc2, 0x86, 0x74)),   # 清水红砖
    "brick_red_dk":     ("brick", 14, (0xb2, 0x76, 0x66)),
    "brick_grey":       ("brick", 12, (0xa6, 0xaa, 0xae)),   # 青砖
    "brick_grey_dk":    ("brick", 13, (0x92, 0x97, 0x9b)),
    "tile_brown":       ("roof_tile", 10, (0xb4, 0xaa, 0x9e)),  # 灰褐色平瓦
    "tile_brown_dk":    ("roof_tile", 11, (0xa2, 0x98, 0x8c)),
    "tile_xuetang":     ("roof_tile", 12, (0xc8, 0x7e, 0x6a)),
    "tile_xuetang_dk":  ("roof_tile", 13, (0xb6, 0x6e, 0x5c)),
    "tile_slate":       ("roof_tile", 14, (0x88, 0x8e, 0x92)),  # 筒瓦
    "tile_slate_dk":    ("roof_tile", 15, (0x76, 0x7c, 0x80)),
    "copper":           ("roof_metal", 10, (0x9c, 0xb4, 0xa6)),  # 大礼堂的铜皮穹顶
    "copper_lt":        ("roof_metal", 11, (0xac, 0xc2, 0xb4)),
    "copper_dk":        ("roof_metal", 12, (0x8a, 0x9e, 0x90)),
    # 通用
    "shade":            ("wall", 14,  (0x34, 0x38, 0x3d)),   # 窗后、檐下的暗部
    "bronze":           ("metal", 8,  (0x4a, 0x3c, 0x36)),   # 深褐色金属
    "bronze_lt":        ("metal", 9,  (0x6a, 0x5a, 0x50)),
    "glass_dark":       ("glass", 9,  (0x2c, 0x4a, 0x5c)),
    "glass_mid":        ("glass", 10, (0x3c, 0x5f, 0x70)),
    "window_dark":      ("window_lit", 4, (0x2f, 0x3a, 0x44)),
    "window_mid":       ("window_lit", 5, (0x3e, 0x4c, 0x58)),
    "timber":           ("wood", 4,   (0xdc, 0xae, 0x78)),
    "timber_dk":        ("wood", 5,   (0xba, 0x88, 0x56)),
    "roof_blue":        ("roof_metal", 8, (0x4a, 0x5f, 0x78)),   # 天窗、光伏板
    "roof_white":       ("roof_metal", 9, (0xc9, 0xcc, 0xce)),
}

def build_palette():
    """Returns list of 256 RGBA; palette[i] is the color of color index i (index 0 = empty)."""
    pal = [(0, 0, 0, 0)] + [(255, 0, 255, 255)] * 255
    for start, end, key, zh, base, _ in RANGES:
        for i, c in enumerate(_ramp(base, end - start + 1)):
            pal[start + i] = c
    for key, shade, rgb in SPECIALS.values():
        pal[idx(key, shade)] = (*rgb, 255)
    return pal

INDEX = {key: start for start, _, key, *_ in RANGES}

def idx(key, shade=0):
    start, end = next((s, e) for s, e, k, *_ in RANGES if k == key)
    assert start + shade <= end, (key, shade)
    return start + shade

def named(name):
    """固定颜色的编号，例如 named("granite_pink")"""
    key, shade, _ = SPECIALS[name]
    return idx(key, shade)

def type_of(ci):
    for s, e, k, *_ in RANGES:
        if s <= ci <= e:
            return k
    return None
