"""生成校园外面的真实街区：data/schools/<id>/district.json

用法：pip install pyarrow shapely numpy && python3 scripts/district.py ouc-west tsinghua
数据来自 Overture Maps（ODbL；东亚的建筑轮廓来自 Zenodo 8174931，CC BY 4.0）：建筑轮廓、道路、公交站、校门。
数据里大多没有楼层数，按占地大小和形状估计：小房子 1-2 层，板楼 6 层，塔楼更高。
只读每个 parquet 文件里和学校有关的部分，全程一两分钟。--cache 目录 会把下载结果存下来，调规则时不用重新下载。
坐标和 campus.json 一致：x 向东、z 向南，单位米；写进文件时是分米整数，每个点存和上一个点的差。
"""
import argparse, json, math, os, re, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pyarrow.compute as pc
import pyarrow.parquet as pq
from shapely import STRtree, from_wkb, make_valid
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'schools')
HOST = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
MARGIN = 800  # 校园边界外取多远（米）
R = 6378137.0
TYPES = {'building': 'theme=buildings/type=building/', 'segment': 'theme=transportation/type=segment/',
         'infrastructure': 'theme=base/type=infrastructure/', 'land_use': 'theme=base/type=land_use/', 'water': 'theme=base/type=water/'}
COLUMNS = {'building': ['id', 'names', 'sources', 'height', 'num_floors', 'subtype', 'class', 'is_underground'], 'segment': ['id', 'subtype', 'class'],
           'infrastructure': ['id', 'names', 'subtype', 'class'], 'land_use': ['id', 'names', 'subtype', 'class'], 'water': ['id', 'subtype', 'class']}

# 每校的特点：roof=老房子的屋顶颜色（海边村子是红瓦，北京平房是灰瓦）
STYLE = {'ouc-west': {'roof': '#b4553d'}, 'tsinghua': {'roof': '#6f7377'}}

ROADS = {'motorway': (22, 'major'), 'trunk': (20, 'major'), 'primary': (18, 'major'), 'secondary': (15, 'major'), 'tertiary': (11, 'major'),
         'residential': (6, 'minor'), 'unclassified': (7, 'minor'), 'living_street': (5, 'minor'), 'service': (4, 'service'), 'pedestrian': (4, 'path')}
KINDS = ['residential', 'other', 'teaching', 'dormitory', 'office', 'canteen', 'sports', 'library']
KIND_OF = {'apartments': 'residential', 'residential': 'residential', 'house': 'residential', 'bungalow': 'residential', 'dormitory': 'dormitory', 'school': 'teaching',
           'university': 'teaching', 'college': 'teaching', 'kindergarten': 'teaching', 'office': 'office', 'commercial': 'office', 'hotel': 'office', 'hospital': 'office',
           'retail': 'canteen', 'library': 'library', 'sports_hall': 'sports', 'stadium': 'sports'}
SKIP = {'greenhouse', 'shelter', 'roof', 'carport', 'grandstand', 'toilets'}


# ---------- 下载 ----------

def get(url, headers=None, tries=4):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=40)
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(1 + i)


class RemoteFile:
    """按需读取的远程文件（HTTP Range），给 pyarrow 用"""
    def __init__(self, url):
        self.url, self.pos, self.closed = url, 0, False
        self.size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=40).headers['Content-Length'])
    def readable(self): return True
    def seekable(self): return True
    def writable(self): return False
    def tell(self): return self.pos
    def flush(self): pass
    def close(self): self.closed = True
    def seek(self, offset, whence=0):
        self.pos = {0: offset, 1: self.pos + offset, 2: self.size + offset}[whence]
        return self.pos
    def read(self, n=-1):
        n = self.size - self.pos if n is None or n < 0 else n
        if not n:
            return b''
        data = get(self.url, {'Range': f'bytes={self.pos}-{self.pos + n - 1}'}).read()
        self.pos += len(data)
        return data


def listing(prefix, tag='Key', extra=''):
    out, token = [], ''
    while True:
        x = get(f'{HOST}?list-type=2&prefix={prefix}{extra}' + (f'&continuation-token={urllib.parse.quote(token)}' if token else '')).read().decode()
        out += re.findall(f'<{tag}>([^<]*)</{tag}>', x)
        m = re.search('<NextContinuationToken>([^<]*)', x)
        if not m:
            return out
        token = m[1]


def fetch(kind, release, boxes):
    """一种要素在几个范围里的全部记录：{学校: [记录]}"""
    def scan(key):
        f = pq.ParquetFile(RemoteFile(HOST + key))
        md = f.metadata
        col = {md.row_group(0).column(i).path_in_schema: i for i in range(md.num_columns)}
        def hit(g, b):
            s = lambda n: md.row_group(g).column(col[n]).statistics
            return s('bbox.xmin').min <= b[2] and s('bbox.xmax').max >= b[0] and s('bbox.ymin').min <= b[3] and s('bbox.ymax').max >= b[1]
        out = []
        for g in range(md.num_row_groups):
            want = [(k, b) for k, b in boxes.items() if hit(g, b)]
            if not want:
                continue
            t = f.read_row_group(g, columns=COLUMNS[kind] + ['bbox', 'geometry'])
            at = {k: pc.struct_field(t['bbox'], k) for k in ('xmin', 'xmax', 'ymin', 'ymax')}
            for k, b in want:
                m = pc.and_(pc.and_(pc.less(at['xmin'], b[2]), pc.greater(at['xmax'], b[0])), pc.and_(pc.less(at['ymin'], b[3]), pc.greater(at['ymax'], b[1])))
                out += [(k, r) for r in t.filter(m).drop_columns(['bbox']).to_pylist()]
        return out
    keys = [k for k in listing(f'{release}{TYPES[kind]}') if k.endswith('.parquet')]
    res = {k: [] for k in boxes}
    with ThreadPoolExecutor(24) as ex:
        for rows in ex.map(scan, keys):
            for k, r in rows:
                r['geometry'] = r['geometry'].hex()
                res[k].append(r)
    return res


# ---------- 整理 ----------

def estimate(poly, rec, low):
    """层数和屋顶：有数据用数据，没有就看占地大小和形状。low：周围都是小房子（村子、平房区），连排的长条也按平房算"""
    area = poly.area
    r = poly.minimum_rotated_rectangle
    xy = list(r.exterior.coords) if r.geom_type == 'Polygon' else [(0, 0), (1, 0), (1, 1)]
    a, b = sorted((math.dist(xy[0], xy[1]), math.dist(xy[1], xy[2])))
    fill = area / max(1, a * b)
    house = area < 230 or rec['class'] in ('bungalow', 'house')
    if rec['num_floors']:
        levels = rec['num_floors']
    elif rec['height']:
        levels = rec['height'] / 3.2
    elif rec['class'] == 'bungalow' or area < 130:
        levels = 1
    elif house:
        levels = 2 if fill > 0.85 and a > 8 else 1
    elif low and a < 16 and area < 900:
        levels = 2 if a > 11 else 1
    elif 9 < a < 19 and b > a * 2.2:   # 板楼
        levels = 6
    elif 350 < area < 1100 and b < a * 1.7 and rec['subtype'] == 'residential':  # 塔楼
        levels = 16
    else:
        levels = 2 if area < 450 else 4
    pitched = (house or low) and levels <= 2 and fill > 0.8
    return max(1, min(40, round(levels))), 1 if pitched else 0


def pack(points):
    out, px, pz = [], 0, 0
    for x, z in points:
        x, z = round(x * 10), round(z * 10)
        out += [x - px, z - pz]
        px, pz = x, z
    return out


def build(school, raw):
    with open(f'{DATA}/{school}/campus.json', encoding='utf-8') as f:
        campus = json.load(f)
    o, b, style = campus['origin'], campus['bounds'], STYLE.get(school, {})
    k = math.cos(math.radians(o['lat'])) * math.pi / 180 * R
    kz = math.pi / 180 * R
    def local(rec):
        from shapely import transform
        g = transform(from_wkb(bytes.fromhex(rec['geometry'])), lambda p: (p - [o['lon'], o['lat']]) * [k, -kz])
        return g if g.is_valid else make_valid(g)
    area = box(b['minX'] - MARGIN, b['minZ'] - MARGIN, b['maxX'] + MARGIN, b['maxZ'] + MARGIN)
    inner = box(b['minX'], b['minZ'], b['maxX'], b['maxZ'])

    taken = [Polygon(q['footprint']).buffer(0) for q in campus['buildings']]
    streets = [LineString(q['points']).buffer(max(1, q['width'] / 2 - 0.5)) for q in campus['roads'] if q['kind'] in ('major', 'minor')]
    keep_out = [Polygon(q['polygon']).buffer(0) for q in campus['areas'] if q['kind'] in ('water', 'pitch', 'track')]
    keep_out += [local(r) for r in raw['water'] if 'Polygon' in from_wkb(bytes.fromhex(r['geometry'])).geom_type]
    keep_out += [local(r) for r in raw['land_use'] if r['class'] in ('pitch', 'track')]
    # 学校自己的范围：里面只信 campus.json（数据里还留着拆掉的工棚）
    own = [local(r) for r in raw['land_use'] if r['class'] == 'university' and (r['names'] or {}).get('primary', '').startswith(campus['name'][:4])]
    keep_out += [g.buffer(-2) for g in own]
    coast = None
    path = f'{DATA}/{school}/surroundings.json'
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            coast = json.load(f).get('coast')
    if coast:  # 沙滩和海
        far = 9000 if coast['sea'] == 'east' else -9000
        line = coast['line']
        keep_out.append(Polygon(line + [[far, line[-1][1]], [far, line[0][1]]]).buffer(0).buffer(coast['beach'] + 6))

    roads = []
    known = unary_union([LineString(q['points']).buffer(q['width'] / 2 + 5) for q in campus['roads']] + own)
    for r in raw['segment']:
        if r['subtype'] != 'road' or r['class'] not in ROADS:
            continue
        w, kind = ROADS[r['class']]
        g = local(r).intersection(area)
        # 边界内的只补 campus.json 没有的：校外的村道、马路
        for inside, part in ((0, g.difference(inner)), (1, g.intersection(inner).difference(known))):
            for line in getattr(part, 'geoms', [part]):
                if line.geom_type == 'LineString' and line.length > (30 if inside else 12):
                    roads.append((inside, w, kind, line.simplify(0.5)))
    streets += [g.buffer(max(1, w / 2 - 1)) for _, w, kind, g in roads if kind in ('major', 'minor')]

    blocked = STRtree([g for g in taken + streets + keep_out if not g.is_empty])
    rows, seen = [], []
    recs = [r for r in raw['building'] if not r['is_underground'] and r['class'] not in SKIP]
    # 有楼层、来自 OSM 的优先；重叠的只留一个
    recs.sort(key=lambda r: (not (r['num_floors'] or r['height']), r['sources'][0]['dataset'] != 'OpenStreetMap', r['id']))
    parts = []
    for r in recs:
        g = local(r)
        for p in getattr(g, 'geoms', [g]):
            # 又细又长的是高架和围墙，不是楼
            if p.geom_type == 'Polygon' and p.area >= 14 and area.contains(p) and 4 * math.pi * p.area / p.length ** 2 > 0.06:
                parts.append((r, p))
    tree = STRtree([p.centroid for _, p in parts])
    def low_rise(p):
        near = sorted(parts[i][1].area for i in tree.query(p.centroid.buffer(90)))
        return len(near) > 6 and near[len(near) // 2] < 330
    for r, p in parts:
        hit = sum(p.intersection(blocked.geometries[i]).area for i in blocked.query(p))
        if hit > p.area * 0.12:
            continue
        if any(p.intersection(q).area > min(p.area, q.area) * 0.2 for q in seen if q.intersects(p)):
            continue
        q = p.simplify(0.5)
        ring = list(q.exterior.coords)[:-1]
        if len(ring) < 3 or q.area < 14:
            continue
        seen.append(p)
        if not q.exterior.is_ccw:
            ring.reverse()
        levels, roof = estimate(p, r, low_rise(p))
        kind = KIND_OF.get(r['class']) or ('residential' if r['subtype'] == 'residential' or p.area < 230 else 'other')
        rows.append([1 if inner.intersects(p) else 0, levels, roof, KINDS.index(kind)] + pack(ring))

    # 房子之间的水泥地：每栋楼外扩几米连成片，挖掉马路
    ground = unary_union([p.buffer(7) for p in seen]).buffer(-3.5)
    ground = ground.difference(unary_union([g.buffer(w / 2) for _, w, _, g in roads if g.length > 0] + [LineString(q['points']).buffer(q['width'] / 2) for q in campus['roads']] + keep_out))
    yards = []
    for inside, part in ((0, ground.difference(inner)), (1, ground.intersection(inner))):
        for g in getattr(part.simplify(1.2), 'geoms', [part]):
            if g.geom_type == 'Polygon' and g.area > 60:
                yards.append([inside] + [pack(list(r.coords)[:-1]) for r in [g.exterior] + [h for h in g.interiors if Polygon(h).area > 150]])

    def points(cls):
        out = []
        for r in raw['infrastructure']:
            name = (r['names'] or {}).get('primary')
            if r['class'] != cls or not name:
                continue
            c = local(r).centroid
            if area.contains(c) and not any(q['name'] == name and math.dist((q['x'], q['z']), (c.x, c.y)) < 12 for q in out):
                out.append({'name': name, 'x': round(c.x, 1), 'z': round(c.y, 1)})
        return out

    used = {s['dataset'] for r, _ in parts for s in r['sources']}
    out = {'source': 'Overture Maps Foundation (ODbL)' + (', Zenodo 8174931 (CC BY 4.0)' if any('zenodo' in u for u in used) else ''), 'release': raw['release'],
           'kinds': KINDS, 'buildings': sorted(rows, key=lambda q: (q[4], q[5])), 'roads': [[i, w, kind] + pack(g.coords) for i, w, kind, g in roads], 'yards': yards, **style,
           'stops': points('bus_stop'), 'gates': [g for g in points('gate') if own and unary_union(own).buffer(40).contains(Point(g['x'], g['z']))]}
    with open(f'{DATA}/{school}/district.json', 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    lv = [q[1] for q in rows]
    print(f"{school}: 建筑 {len(rows)}（校园边界内 {sum(q[0] for q in rows)}），1-2 层 {sum(v <= 2 for v in lv)}，道路 {len(roads)} 段，公交站 {len(out['stops'])}，校门 {len(out['gates'])}，{os.path.getsize(f.name) // 1024} KB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('schools', nargs='+')
    ap.add_argument('--cache')
    a = ap.parse_args()
    boxes = {}
    for s in a.schools:
        with open(f'{DATA}/{s}/campus.json', encoding='utf-8') as f:
            c = json.load(f)
        o, b = c['origin'], c['bounds']
        k, kz = math.cos(math.radians(o['lat'])) * math.pi / 180 * R, math.pi / 180 * R
        boxes[s] = [o['lon'] + (b['minX'] - MARGIN) / k, o['lat'] - (b['maxZ'] + MARGIN) / kz, o['lon'] + (b['maxX'] + MARGIN) / k, o['lat'] - (b['minZ'] - MARGIN) / kz]
    cache = os.path.join(a.cache, 'overture.json') if a.cache else None
    if cache and os.path.exists(cache):
        with open(cache, encoding='utf-8') as f:
            raw = json.load(f)
    else:
        release = sorted(listing('release/', 'Prefix', '&delimiter=/')[1:])[-1]
        print('Overture', release)
        with ThreadPoolExecutor(5) as ex:
            got = dict(zip(TYPES, ex.map(lambda t: fetch(t, release, boxes), TYPES)))
        raw = {s: {'release': release.split('/')[1], **{t: got[t][s] for t in TYPES}} for s in a.schools}
        if cache:
            os.makedirs(a.cache, exist_ok=True)
            with open(cache, 'w', encoding='utf-8') as f:
                json.dump(raw, f, ensure_ascii=False)
    for s in a.schools:
        build(s, raw[s])


if __name__ == '__main__':
    main()
