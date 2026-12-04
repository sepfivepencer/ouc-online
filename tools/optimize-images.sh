#!/usr/bin/env bash
# 把 reference/ 里的高清原图压缩成线上用的 WebP（最长边 1600px）。
# 用法：bash tools/optimize-images.sh    依赖：cwebp（brew install webp）、sips（macOS 自带）
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=web/public/img/buildings
TMP=$(mktemp -d)
mkdir -p "$OUT"

# 源文件 -> 建筑 id（与 web/src/data/campusData.js 的 id 对应）
while IFS='|' read -r src id; do
  [ -z "$src" ] && continue
  sips -Z 1600 "reference/$src" --out "$TMP/$id.png" -s format png >/dev/null
  cwebp -quiet -q 78 -m 6 "$TMP/$id.png" -o "$OUT/$id.webp"
  printf '%-28s %s\n' "$id.webp" "$(du -h "$OUT/$id.webp" | cut -f1)"
done <<'MAP'
buildings/学习综合体_图书馆.png|learning-complex
renderings/学习综合体_中庭悬空木船.jpg|learning-complex-atrium
buildings/工程楼.png|engineering-bldg
buildings/材料楼一期.png|materials-bldg
buildings/食工楼.png|food-sci-bldg
buildings/海洋生物资源开发中心.png|marine-bio-center
buildings/望海苑及望海餐厅.png|wanghai
buildings/听海苑及听海餐厅.png|tinghai
renderings/体育教学中心及游泳馆_效果图.jpg|sports-center
MAP
rm -rf "$TMP"
