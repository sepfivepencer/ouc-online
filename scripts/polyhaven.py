"""把 Poly Haven（https://polyhaven.com，CC0）的模型和材质转成方块风格的小资源。

用法：pip install trimesh && python3 scripts/polyhaven.py
输出：data/assets/models.json   小方盒列表，src/engine/boxModel.js 直接能用
      data/assets/textures.json 32×32 亮度图，src/engine/atlas.js 使用
原始文件只在临时目录里，用完即删，不进仓库。
"""
import base64, collections, concurrent.futures as cf, io, json, os, tempfile, urllib.request
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'assets')
TILE = 32

# 本项目里的名字: (Poly Haven 资源名, 目标高度（米，None = 原尺寸）, 方块边长)
MODELS = {
    'lampSmall': ('street_lamp_01', 3.6, 0.1),
    'plant': ('potted_plant_04', 0.95, 0.07),
    'picnic': ('wooden_picnic_table', None, 0.14),
    'rock': ('rock_07', 1.3, 0.2),
    'buoy': ('ocean_buoy', 3.2, 0.16),
}
# 图块名: (Poly Haven 材质, 对比度)。只替换自然材质，砖缝、瓦片这些规则图案仍由程序画
TEXTURES = {
    'grass_top': ('leafy_grass', .10), 'soil': ('forrest_ground_01', .10), 'plaster': ('plastered_wall', .035),
    'plaster_top': ('concrete_floor_02', .045), 'bark': ('bark_brown_02', .12), 'sand': ('coast_sand_01', .05), 'wood': ('wood_floor_deck', .09),
}


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'voxel-asset-converter/1.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def voxelize(asset, height, cell):
    """在三角面上密集取点，落进格子取平均色，再把相邻同色格子并成长方体"""
    import trimesh
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))['gltf']['1k']['gltf']
    with tempfile.TemporaryDirectory() as d:
        for rel, f in [(f'{asset}.gltf', files), *files['include'].items()]:
            p = os.path.join(d, rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'wb') as h:
                h.write(get(f['url']))
        scene = trimesh.load(os.path.join(d, f'{asset}.gltf'), force='scene')
        rng = np.random.default_rng(7)
        pts, cols = [], []
        lo, hi = scene.bounds
        k = height / (hi[1] - lo[1]) if height else 1.0
        for m in scene.dump():
            n = int(min(600000, max(4000, m.area * k * k / (cell * cell) * 60)))
            p, face = trimesh.sample.sample_surface(m, n, seed=rng)
            tri = m.triangles[face]
            bary = trimesh.triangles.points_to_barycentric(tri, p)
            mat = m.visual.material
            img = getattr(mat, 'baseColorTexture', None)
            if img is not None:
                uv = (m.visual.uv[m.faces[face]] * bary[:, :, None]).sum(1) % 1
                a = np.asarray(img.convert('RGBA')).astype(float) / 255
                c = a[np.minimum(((1 - uv[:, 1]) * a.shape[0]).astype(int), a.shape[0] - 1), np.minimum((uv[:, 0] * a.shape[1]).astype(int), a.shape[1] - 1)]
                keep = c[:, 3] > .5
                p, c = p[keep], c[keep, :3]
            else:
                c = np.tile((np.asarray(mat.baseColorFactor if mat.baseColorFactor is not None else [160, 160, 160, 255])[:3] / 255.0), (n, 1))
            pts.append(p); cols.append(c)
    P = (np.concatenate(pts) - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) * k
    C = np.concatenate(cols)
    g = np.floor(P / cell).astype(int)
    acc = collections.defaultdict(lambda: [0, np.zeros(3)])
    keys, inv = np.unique(g, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    cnt = np.bincount(inv)
    mean = np.stack([np.bincount(inv, C[:, q]) / cnt for q in range(3)], 1)
    ok = cnt > cnt.max() * .02
    # 颜色归成少数几种，方便合并
    img = Image.fromarray((mean[ok][None] * 255).astype(np.uint8)).quantize(7, kmeans=2)
    pal = np.asarray(img.getpalette()[:21]).reshape(-1, 3)
    vox = {tuple(int(v) for v in q): int(i) for q, i in zip(keys[ok], np.asarray(img)[0])}
    boxes = []
    while vox:
        (x, y, z), c = min(vox.items(), key=lambda t: (t[0][1], t[0][2], t[0][0]))
        size = [1, 1, 1]
        for ax in (0, 2, 1):
            while True:
                nxt = [(x + i, y + j, z + l) for i in range(size[0]) for j in range(size[1]) for l in range(size[2])]
                nxt = {tuple(v + (size[ax] if a == ax else 0) for a, v in enumerate(q)) for q in nxt}
                if not all(vox.get(q) == c for q in nxt):
                    break
                size[ax] += 1
        for i in range(size[0]):
            for j in range(size[1]):
                for l in range(size[2]):
                    vox.pop((x + i, y + j, z + l))
        boxes.append([x, y, z, *size, c])
    return {'asset': asset, 'cell': cell, 'colors': ['#%02x%02x%02x' % tuple(p) for p in pal.tolist()], 'boxes': boxes}


def texture(asset, contrast):
    f = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    im = Image.open(io.BytesIO(get(f['Diffuse']['1k']['jpg']['url']))).convert('L').resize((TILE, TILE), Image.BOX)
    a = np.asarray(im).astype(float)
    a = (a - a.mean()) / (a.std() or 1)
    lum = np.clip(.85 + np.clip(a, -2.5, 2.5) * contrast, 0, 1.15)  # 平均亮度和 atlas.js 的 TEX_MEAN 一致
    return {'asset': asset, 'data': base64.b64encode(np.round(lum / 1.15 * 255).astype(np.uint8).tobytes()).decode()}


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    note = 'Poly Haven (polyhaven.com), CC0 1.0；由 scripts/polyhaven.py 生成'
    with cf.ThreadPoolExecutor(4) as ex:
        tex = dict(zip(TEXTURES, ex.map(lambda t: texture(*t), TEXTURES.values())))
        mod = dict(zip(MODELS, ex.map(lambda t: voxelize(*t), MODELS.values())))
    for k, m in mod.items():
        print(k, m['asset'], len(m['boxes']), 'boxes')
    for name, items in (('textures', tex), ('models', mod)):
        with open(f'{OUT}/{name}.json', 'w', encoding='utf-8') as f:
            json.dump({'source': note, 'items': items}, f, ensure_ascii=False, separators=(',', ':'))
