"""把星表打包成 data/sky/stars.json（约 5000 颗肉眼可见的星）。

用法：python3 scripts/stars.py stars.6.json
stars.6.json 来自 https://github.com/ofrohn/d3-celestial 的 data 目录（BSD-3-Clause，数据源自 XHIP 星表）。
每颗星 6 字节：赤经、赤纬（uint16，满量程 360° / 180°）、星等（(mag + 2) × 25）、色指数（(bv + 0.5) × 80）。按从亮到暗排。
"""
import base64, json, os, struct, sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'sky', 'stars.json')


def main(path):
    with open(path, encoding='utf-8') as f:
        stars = json.load(f)['features']
    stars.sort(key=lambda s: s['properties']['mag'])
    clip = lambda v, hi: max(0, min(hi, round(v)))
    data = b''
    for s in stars:
        ra, dec = s['geometry']['coordinates']
        bv = float(s['properties']['bv'] or 0.6)
        data += struct.pack('<HHBB', clip((ra % 360) / 360 * 65535, 65535), clip((dec + 90) / 180 * 65535, 65535), clip((s['properties']['mag'] + 2) * 25, 255), clip((bv + 0.5) * 80, 255))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'source': 'd3-celestial stars.6.json', 'license': 'BSD-3-Clause, Copyright (c) 2015, Olaf Frohn', 'epoch': 'J2000', 'count': len(stars), 'data': base64.b64encode(data).decode()}, f)
    print(len(stars), '颗，', os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main(sys.argv[1])
