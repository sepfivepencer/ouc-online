"""生成学校外围的真实地形：data/schools/<id>/surroundings.json

用法：python3 scripts/surroundings.py ouc-west
高程来自 AWS Open Data 的 Terrain Tiles（Mapzen，SRTM 等来源）；海岸线是对照卫星图手工描的折线。
坐标和 campus.json 一致：x 向东、z 向南，单位米，原点是学校中心。
"""
import base64, io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'schools')
ZOOM, CELL, HALF = 12, 64, 60  # 瓦片级别、格子边长（米）、半边格子数

# 海岸线从北到南；sea 是海在折线的哪一侧
COASTS = {
    'ouc-west': {
        'sea': 'east', 'beach': 34, 'forecast': {'lat': 35.765, 'lon': 120.05},  # forecast：取潮位和海浪的位置
        'line': [[640, -4200], [700, -2900], [768, -1767], [748, -1322], [864, -1070], [990, -856], [980, -702],
                 [768, -605], [612, -430], [496, -217], [481, -23], [496, 248], [554, 461], [719, 529], [709, 616],
                 [535, 733], [302, 888], [186, 1043], [70, 1198], [-17, 1372], [-76, 1620], [-300, 2300], [-700, 3000], [-500, 4200]],
    },
}

# 每校的招牌环境：street 行道树树种权重；groves 按名字指定整片树种；lotus 种荷花的水面；bikes 停放的自行车多少；boats 渔船
SCENES = {
    'ouc-west': {'street': {'blossom': 0.45, 'evergreen': 0.35, 'plain': 0.2}, 'bikes': 0.5, 'boats': 5},
    'tsinghua': {'street': {'ginkgo': 0.45, 'plain': 0.45, 'evergreen': 0.1}, 'groves': {'百年银杏林': 'ginkgo', '世纪林': 'evergreen'},
                 'lotus': ['荷花池', '水木清华池'], 'bikes': 1.6},
}


def main(school):
    with open(f'{DATA}/{school}/campus.json', encoding='utf-8') as f:
        o = json.load(f)['origin']
    n = 2 ** ZOOM * 256
    mpp = 40075016.686 * math.cos(math.radians(o['lat'])) / n
    px = (o['lon'] + 180) / 360 * n
    py = (1 - math.asinh(math.tan(math.radians(o['lat']))) / math.pi) / 2 * n
    tiles = {}

    def height(x, z):
        gx, gy = int(px + x / mpp), int(py + z / mpp)
        k = (gx // 256, gy // 256)
        if k not in tiles:
            url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{k[0]}/{k[1]}.png'
            a = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=30).read())).convert('RGB')).astype(float)
            tiles[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return tiles[k][gy % 256, gx % 256]

    size = HALF * 2
    H = np.array([[height((i - HALF + .5) * CELL, (j - HALF + .5) * CELL) for i in range(size)] for j in range(size)])
    base = float(np.median(H[HALF - 6:HALF + 6, HALF - 12:HALF + 6]))  # 校园所在高度当作 0
    rel = np.clip(np.round((H - base) / 2), 0, 255).astype(np.uint8)    # 每级 2 米
    out = {
        'source': 'Terrain Tiles (Mapzen / AWS Open Data; SRTM, GMTED2010)',
        'terrain': {'cell': CELL, 'size': size, 'step': 2, 'data': base64.b64encode(rel.tobytes()).decode()},
        'coast': COASTS.get(school),
        'scene': SCENES.get(school, {}),
    }
    with open(f'{DATA}/{school}/surroundings.json', 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print(school, 'base', base, 'max', int(rel.max()) * 2, 'm')


for s in sys.argv[1:]:
    main(s)
