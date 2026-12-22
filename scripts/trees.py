"""从树冠高度图里找出每一棵树：data/schools/<id>/trees.json

用法：pip install rasterio numpy scipy && python3 scripts/trees.py tsinghua
数据来自 Meta / WRI 的全球树冠高度图 v2（CC BY 4.0，约 1 米分辨率，由卫星影像推算）。
海大西海岸不用它：那里的影像是 2019 年 7 月的，和现在的校园对不上。
做法：高度图里的局部最高点当作树顶，连片的树林里按间距补满；树冠大小由归它的树冠面积算出来，所以覆盖面积和真实的一致。
坐标和 campus.json 一致（x 向东、z 向南，米）。每棵树 6 字节：x、z（分米，减去 x0、z0，uint16）、树高（0.2 米）、树冠半径（分米），整体转成 base64。
"""
import argparse, base64, json, math, os
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from scipy.ndimage import gaussian_filter, maximum_filter
from scipy.spatial import cKDTree

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'schools')
URL = '/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{}.tif'
R = 6378137.0
MARGIN = 420    # 校园边界外多少米也取
MIN_HEIGHT = 3  # 矮于这个的算灌木
GAP = (4.6, .27, 6, 10)  # 树和树至少隔多远（米）：基数、每米树高加多少、最小、最大
OUTSIDE = 1.7   # 校园外面放宽多少倍


def quadkey(lon, lat, zoom=10):
    n = 2 ** zoom
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return ''.join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in reversed(range(zoom)))


def run(school):
    campus = json.load(open(f'{DATA}/{school}/campus.json', encoding='utf-8'))
    o, b = campus['origin'], campus['bounds']
    k = math.cos(math.radians(o['lat']))
    mx = lambda x: R * math.radians(o['lon']) + x / k                      # 本地米 -> 网络墨卡托
    my = lambda z: R * math.asinh(math.tan(math.radians(o['lat'] - math.degrees(z / R))))
    x0, z0, x1, z1 = b['minX'] - MARGIN, b['minZ'] - MARGIN, b['maxX'] + MARGIN, b['maxZ'] + MARGIN
    with rasterio.open(URL.format(quadkey(o['lon'], o['lat']))) as d:
        win = from_bounds(mx(x0), my(z1), mx(x1), my(z0), d.transform).round_offsets().round_lengths()
        a, t = d.read(1, window=win).astype('float32'), d.window_transform(win)
    a[~np.isfinite(a) | (a > 60)] = 0
    cell = abs(t.a) * k  # 一个像素实际多少米

    # 从高到矮逐个放树：先放局部最高点（真正的树顶），连片的树冠里再按间距补满
    top = gaussian_filter(a, 1.1 / cell)
    J, I = np.nonzero(a >= MIN_HEIGHT)
    peak = (top == maximum_filter(top, size=max(3, round(3 / cell) | 1)))[J, I]
    X, Y = t.c + (I + .5) * t.a, t.f + (J + .5) * t.e
    P = np.stack([(X - R * math.radians(o['lon'])) * k, np.radians(o['lat'] - np.degrees(np.arctan(np.sinh(Y / R)))) * R], 1)
    inside = (P[:, 0] > b['minX']) & (P[:, 0] < b['maxX']) & (P[:, 1] > b['minZ']) & (P[:, 1] < b['maxZ'])
    gap = np.clip(GAP[0] + GAP[1] * a[J, I], *GAP[2:]) * np.where(inside, 1, OUTSIDE)
    free, keep = np.ones(a.shape, bool), []
    disks = {}
    for q in np.argsort(-(top[J, I] + peak * 100), kind='stable'):
        if not free[J[q], I[q]]:
            continue
        keep.append(q)
        n = int(gap[q] / cell * 4)  # 间距按 1/4 像素取整，圆盘可以重复用
        if n not in disks:
            m = n // 4 + 1
            y, x = np.mgrid[-m:m + 1, -m:m + 1]
            disks[n] = m, np.hypot(x, y) >= n / 4
        m, disk = disks[n]
        y0, x0_ = max(0, J[q] - m), max(0, I[q] - m)
        view = free[y0:J[q] + m + 1, x0_:I[q] + m + 1]
        view &= disk[y0 - J[q] + m:, x0_ - I[q] + m:][:view.shape[0], :view.shape[1]]
    P, h = P[keep], a[J, I][keep]
    # 每个树冠像素归最近的树，面积换算成树冠半径
    dist, owner = cKDTree(P).query(np.stack([(t.c + (np.nonzero(a >= 2)[1] + .5) * t.a - R * math.radians(o['lon'])) * k,
                                             np.radians(o['lat'] - np.degrees(np.arctan(np.sinh((t.f + (np.nonzero(a >= 2)[0] + .5) * t.e) / R)))) * R], 1), distance_upper_bound=9)
    area = np.bincount(owner[np.isfinite(dist)], minlength=len(P)) * cell * cell
    r = np.clip(np.sqrt(area / math.pi) * 1.06, 1.2, 6.5)
    order = np.lexsort((P[:, 0], P[:, 1] // 32))
    P, h, r = P[order], h[order], r[order]
    raw = np.zeros(len(P), dtype=[('x', '<u2'), ('z', '<u2'), ('h', 'u1'), ('r', 'u1')])
    raw['x'], raw['z'] = np.round((P[:, 0] - x0) * 10), np.round((P[:, 1] - z0) * 10)
    raw['h'], raw['r'] = np.round(np.clip(h, 0, 50) * 5), np.round(r * 10)
    out = {'source': 'Meta / World Resources Institute, Global Canopy Height Maps v2 (CC BY 4.0)', 'x0': round(x0, 1), 'z0': round(z0, 1), 'count': len(P), 'data': base64.b64encode(raw.tobytes()).decode()}
    path = f'{DATA}/{school}/trees.json'
    json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    n = ((P[:, 0] > b['minX']) & (P[:, 0] < b['maxX']) & (P[:, 1] > b['minZ']) & (P[:, 1] < b['maxZ'])).sum()
    print(f'{school}：{len(P)} 棵（校园范围内 {n}），树高中位 {np.median(h):.1f} 米、最高 {h.max():.0f} 米，树冠半径中位 {np.median(r):.1f} 米，{os.path.getsize(path) // 1024} KB')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('schools', nargs='+')
    for s in p.parse_args().schools:
        run(s)
