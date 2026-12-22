# 地标模型规范

特色建筑（地标）用手工制作的 MagicaVoxel 模型替换自动生成的建筑。加载器（`src/landmarks/`）会按本规范校验，不符合时在浏览器控制台给出 `[地标 <id>] …` 警告；文件损坏或下载失败时保留自动生成的建筑，不会中断加载。

## 目录

```
data/landmarks/
  palette.json          共享调色板：编号段 -> 方块类型（加载器用）
  palette.png           同一份调色板，256×1，MagicaVoxel 可直接导入
  template.vox          新建地标的模板（调色板已设好，_guide 模型标出原点和正门）
  <学校id>/
    manifest.json       这所学校的地标列表
    <地标id>.vox        模型，单个文件 ≤ 1 MB
```

`<学校id>` 是内置学校的 id（如 `tsinghua`）。用户搜索打开的学校 id 是 OSM 编号（如 `r7469216`），所以 manifest 里再写一个 `osm` 字段，两种方式都能匹配到。只有用户打开这所学校时才会下载它的地标文件。

## 约定

| 项目 | 规定 |
|---|---|
| 比例 | 1 体素 = 1 米，和自动生成部分一致 |
| 坐标轴 | MagicaVoxel：X = 东，Y = 北，Z = 上。加载时转换为 Three.js 的 Y 轴向上：`three(x, y, z) = vox(x, z, -y)` |
| 原点 | 所有可见模型合并后的包围盒**底面中心** = manifest 里的经纬度锚点 |
| 地面 | 模型最底层（z = 0）就是地面层，对应世界的 y = 0（草地、路面、台基）。模型里不放地形 |
| 朝向 | 在 MagicaVoxel 里正门朝 **-Y**（南）。manifest 的 `heading` 是俯视顺时针旋转角度，等于模型 +Y 轴指向的方位角（从正北顺时针）。`heading = 0` 时正门朝南，`90` 时朝西，`180` 时朝北，`270` 时朝东 |
| 尺寸 | 单个模型 ≤ 256 × 256 × 256。更大的建筑在一个 .vox 里放多个模型，用 MagicaVoxel 的场景（nTRN 平移）拼接，加载时合并 |
| 旋转 | 不要在 MagicaVoxel 里旋转模型（`_r`），加载器会忽略旋转并警告；朝向统一用 `heading` |
| 辅助模型 | 名字以 `_` 开头的模型（如模板里的 `_guide`）和隐藏的模型不会被加载 |
| 文件 | `data/landmarks/<学校id>/<地标id>.vox`，文件名只用小写字母、数字、`-`、`_`，≤ 1 MB |
| 内容 | 不要做校徽、学校 Logo |

## 调色板

所有地标必须使用 `palette.png` / `template.vox` 里的调色板。颜色编号所在的段决定方块类型，加载器按类型选择材质图集里的纹理、是否透明、夜间是否发光，所以地标和自动生成的建筑光照、风格一致。每段第 0 个是主色，后面是深浅变化；部分靠后的编号换成了真实建筑常见的材料色（红瓦、青砖、粉色花岗岩、陶板等），名字和颜色见 `scripts/landmarks/palette.py` 的 `SPECIALS`。

| 编号 | 类型 | 用途 |
|---|---|---|
| 1–15 | grass | 草地、地面 |
| 16–31 | paving | 铺装、人行道 |
| 32–47 | road | 车行道 |
| 48–63 | brick | 砖墙 |
| 64–79 | stone | 石材、白色线脚、汉白玉 |
| 80–95 | wall | 普通墙面、混凝土 |
| 96–111 | roof_tile | 瓦屋顶 |
| 112–127 | roof_metal | 金属屋顶、铜绿穹顶 |
| 128–143 | glass | 玻璃（半透明，不发光） |
| 144–159 | window_lit | 窗户（夜间发光） |
| 160–175 | wood | 木材、门 |
| 176–191 | metal | 深色金属、栏杆、灯杆 |
| 192–207 | foliage | 树冠、绿篱 |
| 208–223 | trunk | 树干、泥土 |
| 224–239 | water | 水面（半透明） |
| 240–247 | lamp | 灯具（夜间发光） |
| 248–255 | decor | 装饰、匾额 |

颜色和共享调色板不一致时，加载器会警告，并按共享调色板显示。

## manifest.json

```json
{
  "schoolId": "tsinghua",
  "osm": "relation/7469216",
  "landmarks": [
    {
      "id": "thu-auditorium",
      "name": "清华大学大礼堂及草坪",
      "file": "auditorium.vox",
      "lat": 40.001776,
      "lon": 116.3183162,
      "heading": 357,
      "offset": { "east": 0, "north": 0, "up": 0 },
      "clearOverlap": 0.3,
      "osmId": "way/33457842"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `schoolId` | 是 | 和目录名一致 |
| `osm` | 否 | 学校在 OSM 里的对象（`relation/123`、`way/123`），搜索打开的学校靠它匹配 |
| `id` | 是 | 地标 id，小写字母、数字、`-` |
| `name` | 是 | 显示名称 |
| `file` | 是 | 同目录下的 .vox 文件名 |
| `lat`、`lon` | 是 | 锚点（模型底面中心）的经纬度。和 OSM 数据走同一个投影，不依赖 OSM 返回的内容 |
| `heading` | 是 | 0 ≤ heading < 360，见上文「朝向」 |
| `offset` | 否 | 位置微调，单位米：`east` 向东、`north` 向北、`up` 向上 |
| `clearOverlap` | 否 | 清场阈值，默认 0.3 |
| `osmId` | 否 | 只用于开发者模式显示 |
| `enabled` | 否 | 设为 `false` 可以临时停用 |

## 放置和清场

1. 用学校原点的本地投影把锚点经纬度换算成世界坐标（米），加上 `offset`。`heading` 是 90° 的整数倍时锚点对齐到整米。
2. 按 `heading` 旋转（逆映射、最近邻采样，任意角度都不会出现空洞），得到地标占地（所有有体素的列）。
3. 自动生成的建筑里，占地被地标覆盖超过 `clearOverlap`（默认 30%）的会被删除。
4. 体素化其余部分，然后清空地标占地上方的方块（树、路灯等），写入地标。

## 开发者模式（F3）

- 青色框：地标旋转后的对齐框；黄色竖线：锚点；红色轮廓：被清除的自动建筑。
- 点击任意建筑：显示中心经纬度、主轴朝向（最小外接矩形，相对正北顺时针）、占地尺寸、高度。
- 「复制为地标配置」：生成一条可以直接粘贴进 `manifest.json` 的记录。正门不朝南时，把 `heading` 加 90、180 或 270。

## 用脚本建模

两所内置学校的地标都是 Python 脚本生成的：

```
scripts/landmarks/
  make.py          入口：调色板、模板、两所学校的全部地标和 manifest
  kit.py           建模工具：按平面轮廓立墙、开窗、盖坡屋顶，写 .vox 和 manifest 记录
  tsinghua.py      清华大学
  ouc_west.py      中国海洋大学西海岸校区
  lawn.py          大礼堂前的草坪和日晷
  palette.py       共享调色板
  voxio.py         .vox 读写
```

```bash
pip install numpy pillow
npm run landmarks
```

加一栋楼的步骤：

1. 平面轮廓优先用 `Campus.poly(osm_id, heading)` 从 `campus.json` 取；OSM 里没有的，在卫星影像上量，用 `ouc_west.py` 里的 `Trace` 换算。
2. `heading` 填建筑的朝向，轮廓会先转正，墙就和格子对齐；`save()` 会算好锚点经纬度，放置时再转回去。
3. `Scene.walls(plan, z0, z1, style)` 沿轮廓立墙，`style(t, L, h, edge, x, y)` 决定每一格的材料：`t` 是沿这面墙的位置，`L` 是墙长，`h` 是高度，`edge["n"]` 是朝外的方向。
4. 在 `build()` 里加上这栋楼，运行 `npm run landmarks`。

参考照片只用来看外观，不要提交到仓库。
