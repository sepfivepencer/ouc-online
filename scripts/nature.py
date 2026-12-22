"""内置学校周边 5 公里真实记录到的鸟和植物：data/schools/<id>/nature.json

用法：python3 scripts/nature.py ouc-west tsinghua [--cache 目录]
数据来自 iNaturalist 的观察记录（只取物种名和次数，不下载照片）。接口限制每分钟 60 次，两所学校约需半分钟。
"""
import argparse, json, os, time, urllib.parse, urllib.request

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'schools')
API = 'https://api.inaturalist.org/v1/observations/species_counts'
DOMESTIC = {'Gallus gallus', 'Anser anser', 'Meleagris gallopavo'}


def query(cache, key, **params):
    path = cache and os.path.join(cache, key + '.json')
    if path and os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)['results']
    q = urllib.parse.urlencode({'radius': 5, 'locale': 'zh-CN', 'verifiable': 'true', **params})
    with urllib.request.urlopen(f'{API}?{q}', timeout=30) as r:
        data = json.load(r)
    time.sleep(1.1)
    if path:
        os.makedirs(cache, exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f)
    return data['results']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('schools', nargs='+')
    ap.add_argument('--cache')
    a = ap.parse_args()
    for s in a.schools:
        with open(f'{DATA}/{s}/campus.json', encoding='utf-8') as f:
            o = json.load(f)['origin']
        at = {'lat': round(o['lat'], 4), 'lng': round(o['lon'], 4)}
        def rows(results):
            return [[t.get('preferred_common_name') or t['name'], t['name'], r['count']] for r in results for t in [r['taxon']]
                    if t['rank'] in ('species', 'subspecies', 'hybrid') and t['name'] not in DOMESTIC]
        birds = {m: rows(query(a.cache, f'n-{s}-b{m}', iconic_taxa='Aves', month=m, per_page=40, **at))[:24] for m in range(1, 13)}
        plants = rows(query(a.cache, f'n-{s}-p', iconic_taxa='Plantae', per_page=500, **at))
        out = {'source': 'iNaturalist', 'radiusKm': 5, 'birds': birds, 'plants': plants}
        with open(f'{DATA}/{s}/nature.json', 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        print(s, {m: len(b) for m, b in birds.items()}, '植物', len(plants), os.path.getsize(f.name) // 1024, 'KB')


if __name__ == '__main__':
    main()
