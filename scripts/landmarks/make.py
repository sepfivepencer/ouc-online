"""重新生成地标相关文件（需要 numpy、Pillow）：

    python3 scripts/landmarks/make.py

输出：
  data/landmarks/palette.png        共享调色板（MagicaVoxel 可直接导入）
  data/landmarks/palette.json       编号段 -> 方块类型（加载器用）
  data/landmarks/template.vox       新建地标的模板：调色板已设好，_guide 模型标出原点和正门方向
  data/landmarks/tsinghua/*.vox + manifest.json   清华大学的特色建筑（第一条是大礼堂及草坪）
  data/landmarks/ouc-west/*.vox + manifest.json   中国海洋大学西海岸校区的特色建筑
"""
import json, math, os
import numpy as np
from PIL import Image
from palette import RANGES, build_palette, idx
from lawn import build_lawn
from kit import write_manifest
import ouc_west, tsinghua
from voxio import write_vox, read_vox

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'landmarks'))
os.makedirs(f"{ROOT}/tsinghua", exist_ok=True)
pal = build_palette()

# MagicaVoxel 材质：玻璃半透明、窗户和灯发光、铜屋顶金属感（只影响 MagicaVoxel 里的预览）
MATL = {}
for ci in range(idx("glass"), idx("glass") + 16):
    MATL[ci] = {'_type': '_glass', '_trans': '0.5', '_rough': '0.1', '_ior': '0.5'}
for key, n in (("window_lit", 16), ("lamp", 8)):
    for ci in range(idx(key), idx(key) + n):
        MATL[ci] = {'_type': '_emit', '_emit': '0.6', '_flux': '1'}
for ci in range(idx("roof_metal"), idx("roof_metal") + 16):
    MATL[ci] = {'_type': '_metal', '_metal': '0.5', '_rough': '0.4'}


def ensemble(parts):
    """parts: [(name, V, (mx,my,mz))]，坐标是在整组包围盒里的最小角。
    返回 write_vox 需要的 [(name, V, t)]，t = 模型中心相对整组底面中心的位置。"""
    ex = max(m[0] + V.shape[0] for _, V, m in parts)
    ey = max(m[1] + V.shape[1] for _, V, m in parts)
    cx, cy = ex // 2, ey // 2
    out = []
    for name, V, (mx, my, mz) in parts:
        sx, sy, sz = V.shape
        assert max(V.shape) <= 256 and all(d % 2 == 0 for d in V.shape), name
        out.append((name, V, (mx + sx // 2 - cx, my + sy // 2 - cy, mz + sz // 2)))
    return out, (ex, ey)


def verify(path, models):
    r = read_vox(path)
    assert len(r['models']) == len(models)
    for (name, V, _), (size, vox) in zip(models, r['models']):
        assert tuple(size) == V.shape, name
    assert r['palette'] == pal
    assert os.path.getsize(path) <= 1024 * 1024, f"{path} 超过 1 MB"
    print(f"OK {os.path.relpath(path)}: {len(models)} 个模型，{os.path.getsize(path) // 1024} KB")


# ---- 清华大礼堂 + 草坪（礼堂在北，草坪在南，正门朝 -Y = 南）
A, L = tsinghua.build_auditorium(), build_lawn()
models, (EX, EY) = ensemble([("auditorium", A, (20, 150, 0)), ("lawn", L, (0, 0, 0))])
path = f"{ROOT}/tsinghua/auditorium.vox"
write_vox(path, models, pal, MATL)
verify(path, models)

# 锚点 = 整组底面中心。礼堂中心（OSM way/33457842 的中心）在整组中心以北 north_offset 米。
AUD_LAT, AUD_LON = 40.0024487, 116.3182701
AUD_HEADING = 357                       # 中轴线略微偏西
tilt = math.radians(360 - AUD_HEADING)
north_offset = (150 + A.shape[1] / 2) - EY / 2
auditorium = {
    "id": "thu-auditorium",
    "name": "清华大学大礼堂及草坪",
    "file": "auditorium.vox",
    "lat": round(AUD_LAT - north_offset * math.cos(tilt) / 111320.0, 7),
    "lon": round(AUD_LON + north_offset * math.sin(tilt) / (111320.0 * math.cos(math.radians(AUD_LAT))), 7),
    "heading": AUD_HEADING,
    "osmId": "way/33457842"
}

# ---- 两所学校的其余特色建筑
write_manifest(tsinghua.SCHOOL, tsinghua.OSM, [auditorium, *tsinghua.build()])
write_manifest(ouc_west.SCHOOL, ouc_west.OSM, ouc_west.build(), ouc_west.SPAWN)

# ---- 模板：building（地面一层草）+ _guide（原点柱、指向 -Y 的箭头；加载器会忽略 _ 开头的模型）
S = 64
G = np.zeros((S, S, 2), np.uint8)
G[:, :, 0] = idx("grass")
guide = np.zeros((S, S, 8), np.uint8)
c = S // 2
guide[c - 1:c + 1, c - 1:c + 1, 0:8] = idx("decor")          # 原点（底面中心）
for k in range(1, 12):                                         # 箭头：正门方向 -Y
    guide[c - 1:c + 1, c - 1 - k, 0] = idx("lamp")
for k in range(4):
    guide[c - 1 - k:c + 1 + k, c - 12 + k, 0] = idx("lamp")
write_vox(f"{ROOT}/template.vox", [("building", G, (0, 0, 1)), ("_guide", guide, (0, 0, 4))], pal, MATL)
verify(f"{ROOT}/template.vox", [("building", G, 0), ("_guide", guide, 0)])

# ---- 调色板
img = Image.new('RGBA', (256, 1))
for i in range(256):
    img.putpixel((i, 0), pal[i + 1] if i < 255 else (0, 0, 0, 0))  # 第 i 个像素 = 颜色编号 i+1
img.save(f"{ROOT}/palette.png")
pj = {
    "name": "gtaschool.tech shared voxel palette", "version": 1,
    "note": "Color index i (1-255) in .vox XYZI data. Index 0 = empty. Each range is one block type; the loader picks the Three.js material by range, so all .vox models share lighting with the procedural buildings.",
    "ranges": [dict(start=s, end=e, type=k, zh=zh, material=props) for s, e, k, zh, _, props in RANGES],
    "colors": {str(i): '#%02x%02x%02x' % pal[i][:3] for i in range(1, 256)},
}
json.dump(pj, open(f"{ROOT}/palette.json", "w"), ensure_ascii=False, indent=2)
print("done")
