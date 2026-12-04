#!/usr/bin/env python3
"""
中国海洋大学西海岸校区 OpenStreetMap 矢量与 3D 白模生成脚本
运行方式: python3 fetch_osm_3d.py
输出:
  - ouc_west_coast.geojson (建筑轮廓、道路、水系、用地)
  - ouc_west_coast_3d.obj (可直接导入 Blender / Three.js / Unity 的 3D 建筑白模)
"""
import json
import math
import urllib.parse
import urllib.request

# 校区中心与边界 (WGS-84)
CENTER_LAT = 35.775004
CENTER_LON = 120.030367
BBOX = (35.763, 120.015, 35.787, 120.045)  # south, west, north, east

QUERY = f"""[out:json][timeout:30];
(
  way["building"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  relation["building"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["highway"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["natural"="water"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["landuse"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
);
out body;
>;
out skel qt;
"""

def fetch_osm():
    endpoints = [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
    ]
    data = urllib.parse.urlencode({"data": QUERY}).encode("utf-8")
    for ep in endpoints:
        try:
            req = urllib.request.Request(
                ep,
                data=data,
                headers={"User-Agent": "OUC-3D-Campus-Builder/1.0", "Accept": "*/*"},
            )
            with urllib.request.urlopen(req, timeout=35) as r:
                raw = r.read().decode("utf-8")
                if raw.strip().startswith("{"):
                    return json.loads(raw)
        except Exception as e:
            print(f"Endpoint {ep} failed: {e}")
    raise RuntimeError("All Overpass endpoints failed.")

def latlon_to_meters(lat, lon):
    m_per_deg_lat = 111320.0
    m_per_deg_lon = 111320.0 * math.cos(math.radians(CENTER_LAT))
    x = (lon - CENTER_LON) * m_per_deg_lon
    z = -(lat - CENTER_LAT) * m_per_deg_lat
    return x, z

def main():
    osm = fetch_osm()
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in osm["elements"] if e["type"] == "node"}
    features = []
    obj_verts = []
    obj_faces = []
    v_offset = 1

    for e in osm["elements"]:
        if e["type"] != "way" or "nodes" not in e:
            continue
        coords = [nodes[nid] for nid in e["nodes"] if nid in nodes]
        if len(coords) < 2:
            continue
        tags = e.get("tags", {})
        is_closed = len(coords) >= 4 and coords[0] == coords[-1]
        geom = {
            "type": "Polygon" if is_closed and ("building" in tags or "landuse" in tags or "natural" in tags) else "LineString",
            "coordinates": [coords] if is_closed and ("building" in tags or "landuse" in tags or "natural" in tags) else coords,
        }
        features.append({"type": "Feature", "properties": tags, "geometry": geom})

        if "building" in tags and is_closed:
            levels = float(tags.get("building:levels", 4))
            height = float(tags.get("height", levels * 3.6))
            ring = coords[:-1]
            pts = [latlon_to_meters(lat, lon) for lon, lat in ring]
            n = len(pts)
            for x, z in pts:
                obj_verts.append(f"v {x:.3f} 0.000 {z:.3f}")
            for x, z in pts:
                obj_verts.append(f"v {x:.3f} {height:.3f} {z:.3f}")
            # Side walls
            for i in range(n):
                j = (i + 1) % n
                b0, b1 = v_offset + i, v_offset + j
                t0, t1 = v_offset + n + i, v_offset + n + j
                obj_faces.append(f"f {b0} {b1} {t1} {t0}")
            # Roof polygon
            roof = " ".join(str(v_offset + n + i) for i in range(n))
            obj_faces.append(f"f {roof}")
            v_offset += 2 * n

    with open("ouc_west_coast.geojson", "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, ensure_ascii=False, indent=2)

    with open("ouc_west_coast_3d.obj", "w", encoding="utf-8") as f:
        f.write("# OUC West Coast Campus 3D Whitebox\n")
        f.write("\n".join(obj_verts) + "\n")
        f.write("\n".join(obj_faces) + "\n")

    print(f"Exported {len(features)} GeoJSON features and {len(obj_faces)} OBJ faces.")

if __name__ == "__main__":
    main()
