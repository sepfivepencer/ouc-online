"""Shared ouc-online voxel palette: each range of color indices = one block type."""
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

def build_palette():
    """Returns list of 256 RGBA; palette[i] is the color of color index i (index 0 = empty)."""
    pal = [(0, 0, 0, 0)] + [(255, 0, 255, 255)] * 255
    for start, end, key, zh, base, _ in RANGES:
        for i, c in enumerate(_ramp(base, end - start + 1)):
            pal[start + i] = c
    return pal

INDEX = {key: start for start, _, key, *_ in RANGES}

def idx(key, shade=0):
    start, end = next((s, e) for s, e, k, *_ in RANGES if k == key)
    assert start + shade <= end, (key, shade)
    return start + shade

def type_of(ci):
    for s, e, k, *_ in RANGES:
        if s <= ci <= e:
            return k
    return None
