# gtaschool.tech · 3D 校园游览

输入或选择一所学校，程序自动从 OpenStreetMap 导入校园数据，生成一座卡通风格的 3D 校园。画风有两种：细腻（平滑模型，默认）和方块（像素体素），随时可以切换。你用第三人称或第一人称控制一个自己捏的卡通人物在校园里漫步，也可以切到鸟瞰看全景。建筑的位置是准确的，楼层高度和外观细节是近似的；部分学校的特色建筑用手工制作的地标模型替换。

![在清华大草坪奔跑、滑铲，切到鸟瞰，再到海大西海岸图书馆前](docs/images/demo.gif)

> 建筑、地标和人物都是原创的；部分自然材质和小物件由 Poly Haven 的 CC0 素材转成方块风格。

## 功能

- **搜索学校**：常见高校（约 100 所 985/211）用内置别名表直接命中，中文名、简称（北航、武大）、英文名、缩写都行，不用等网络；其余按名称搜索（Nominatim，中文校名匹配不到时自动换几种查法，慢时自动重试一次），也可以粘贴 OSM 编号或 openstreetmap.org 链接（如 `r10717504`）；从候选列表里选择；选中的是公交站之类的点时自动在附近找校园边界；Overpass 主服务器忙时自动换镜像；结果缓存在浏览器（IndexedDB），第二次打开不联网也能看
- **内置示例**：清华大学、中国海洋大学西海岸校区，特色建筑按实拍照片和真实平面建模（清华 24 处、海大 19 处），完全离线可演示
- **两种画风**：「细腻」沿真实轮廓重建建筑，墙面是直的、弧墙是顺的，窗洞有深度，坡屋顶是真正的斜面，树冠蓬松，道路边缘平滑；「方块」是原来的像素体素。工具栏的「🎨」按钮切换，人留在原地，选择会记住；网址加 `?style=voxel` 或 `?style=smooth` 可以直接指定
- **校园生成**：底层是 1 方块 = 1 米的体素世界；教学楼、宿舍、图书馆、体育馆等用不同外墙；平顶、四坡、双坡、单坡、穹顶屋顶；窗户、门、楼层线脚；草地、道路、广场、跑道、水面、程序生成的树
- **天气和季节**：默认跟随学校当地的实时天气（Open-Meteo）、时间和日期。太阳按经纬度计算；云、雾、雨、雪、雷电、积雪、积水会随天气变化；树按树种开花、变黄、落叶。也可以在「天气」面板里手动切换，只有自己看到，同校的其他人那边不会变
- **真实世界的数据**（打开「天气」面板能看到此刻的情况）：
  - 校外街区：内置学校边界外约 800 米的房子、马路、公交站和校门按真实位置生成（Overture Maps），楼层数是估计的
  - 树：清华的两万多棵树按卫星树冠高度图种，位置、高矮、冠幅都是真的；其他学校没有可靠数据，仍由程序生成
  - 海：海大西海岸的潮位、浪高、水温跟随预报，涨潮退潮时水边线会移动。近岸潮位是近似值，不能用来判断能不能下海
  - 天空：约 5000 颗真实的星星、行星、月亮的位置和月相；中国空间站和国际空间站过境时会从头顶飞过；PM2.5 高时远处发灰，沙尘天发黄
  - 飞机：附近的真实航班（需要部署共享缓存 Worker，没部署时没有飞机）
  - 鸟和野花：按当月在学校附近真实记录到的种类出现（iNaturalist），走近会惊飞，旁边会显示鸟名
  - 作息：按法定节假日、调休、周末和寒暑假决定上不上课，打上下课铃（可以关），课间和饭点路上人多，假期人少，下雨打伞。海大用的是高校常见作息，不是官方时间，在 `data/calendar/timetables.json` 里改
- **校园环境**：行道树、人行道、草丛野花、路灯（夜里真的照亮地面）、长椅、自行车、灌木；内置学校还有真实地形和招牌环境：海大西海岸的海、沙滩和西边的山，清华的荷塘和银杏
- **室内**：走到楼前按 E 进去。每层的范围由外墙推出，按用途布置成图书馆、教室、宿舍、食堂、体育馆、礼堂、展厅，有楼梯，窗外能看到校园。室内布局是按用途生成的，不是真实平面图
- **渲染**：4 倍多重采样抗锯齿、方向光阴影、雾、天空、昼夜切换和时间流动、夜间窗户和路灯发光、可选泛光。细腻画风的砖、瓦、窗都由着色器按米画出来，棱角磨圆，墙角有柔和暗部；方块画风用 32×32 像素材质图集和逐顶点环境光遮蔽
- **手机**：虚拟摇杆和触屏按钮、适配小屏和横屏；默认用省电的画质，并按实际帧率自动调整清晰度（`src/app/quality.js`）
- **游览**：第三人称跟随镜头（遇墙自动拉近）和第一人称、走/跑/跳、自动上一格台阶、鸟瞰模式、建筑名称标签、校内搜索、小地图和可缩放的大地图（双击传送）、截图
- **人物形象**：圆润的 3D 卡通人物，全部由代码生成。8 个预设，也可以自己捏：肤色、眼睛、眉毛、嘴、8 种发型、5 种上衣、3 种下装、帽子、眼镜、书包，颜色随意搭配，支持随机；改动立即生效，保存在这台设备的浏览器里
- **账号**（需要部署账号接口，见 [api/README.md](api/README.md)）：用邮箱验证码或 GitHub 登录后，角色和去过的学校会存到云端，换设备还在。没登录的人打开首页会看到登录框，可以叉掉，叉掉后 7 天内不再弹；不登录也能用全部功能。不保存邮箱原文，GitHub 只读取用户名，可以随时删除账号
- **聊天室**（需要部署账号接口）：每所学校一个，进学校后点「💬 聊天」或按回车打开。谁都能看，登录并起个昵称后可以发言；能看到谁在线，自己的话可以撤回，别人的可以举报。人都离开 5 分钟后，这一轮的记录清空。存了哪些数据写在[隐私说明](public/privacy.html)里
- **看到别人**（需要部署账号接口）：进到同一所学校的人能互相看到对方的角色在走动，头顶有昵称，不登录也行。点好友的角色或昵称就打开私聊，点其他人可以加好友。进楼以后互相看不见
- **好友和私聊**：起了昵称后，在聊天室里点别人的消息或在线名单加好友，对方答应后就能私聊。点好友弹出小窗口，不在同一所学校也能马上收到，不在线的话下次打开会看到
- **分享**：点「🔗 分享」生成一个链接，朋友打开就会进到同一所学校，看到你捏的角色站在你刚才的位置。角色和位置都写在网址里（角色只占 10 个字符），不用登录，也不经过服务器
- **烟花演出**（实验）：打开 `/?lab=fireworks` 填好开场时间、夜空里的字和字幕，生成一条链接。拿到链接的人会在清华大礼堂前看到同一秒开场的烟花，带音乐。内容只写在网址的 `#` 后面，不发给服务器；首页上没有入口
- **动作**：15 根骨头的骨骼蒙皮（髋、躯干、头，左右的肩、肘、腕、胯、膝、踝），走、冲刺、跳、落地缓冲、转弯侧身、眨眼都由公式驱动，没有动画文件
- **地标**：MagicaVoxel `.vox` 模型按经纬度和朝向放置，自动清除被覆盖的自动生成建筑；F3 开发者模式辅助对齐

## 操作

| 按键 | 作用 |
|---|---|
| W A S D / 方向键 | 移动 |
| Shift（按住） | 加速跑：室外 14 米/秒，约为走路的 3 倍；室内 8.5 米/秒 |
| C（奔跑时） | 滑铲：朝前滑约 10 米，逐渐减速；滑行中可以小幅转向，按空格跳起会打断 |
| 空格 | 跳 |
| 鼠标拖动 / 滚轮 | 旋转视角 / 调整距离（小地图上滚轮调范围） |
| E | 进出建筑 |
| V | 第三人称 ↔ 第一人称 |
| B | 漫步 ↔ 鸟瞰 |
| M | 大地图（滚轮 / + − 缩放，拖动平移，双击传送，Esc 关闭） |
| N / T | 白天 ↔ 夜晚 / 时间流动 |
| P | 截图 |
| 回车 / Esc | 打开聊天 / 收起 |
| / | 搜索校内建筑 |
| F3 | 开发者模式 |

手机和平板（触屏）：

| 手势 / 按钮 | 作用 |
|---|---|
| 左下角摇杆 | 移动，推得越多走得越快；手指落在左下区域任意位置都能用 |
| 「跑」/「跳」/「滑铲」 | 跑是开关，再点一次恢复走路；跑的时候才有滑铲 |
| 拖动画面 / 双指 | 转视角（可以边走边转）/ 调整距离 |
| 屏幕中间的绿色按钮 | 靠近楼时进楼、在室内时离开、鸟瞰时回到地面 |
| 💬 | 聊天室和好友，点一下画面收起 |
| 点小地图 | 打开大地图：双指缩放，点一下选位置再传送 |
| ☰ | 视角、鸟瞰、天气、昼夜、标签、形象、截图 |

## 运行

```bash
npm install
npm run dev       # http://localhost:5173
npm run lint      # 代码检查（ESLint）
npm run format    # 自动排版（Prettier）；提交前跑一次，不然 PR 的检查会不通过
npm test          # 单元测试（vitest）
npm run build     # 打包静态站点到 dist/

npx playwright install chromium   # 第一次跑浏览器测试前，下载测试用的浏览器
npm run test:browser              # 浏览器冒烟测试：打开 dist/ 里的网站，进一次清华大学（先 build）
```

## 技术架构

数据管线：

```
内置别名表 / Nominatim 搜索学校 ──► Overpass 查询校园要素 ──► campus.json（JSON Schema + ajv 校验，本地米制坐标）
        ──► 体素化（地面、道路、建筑、屋顶、树） ──► 地标覆盖（.vox，清场） ──► 体素世界（碰撞、室内、小地图）
        ──► 细腻画风：按轮廓挤出建筑 + 地标平滑网格 + 矢量地面 + 实例化的树
            方块画风：区块网格（greedy meshing + AO；远景在 Worker 里合并，近景只做镜头附近的）
        ──► Three.js 渲染（材质、阴影、天空、昼夜、后处理）
```

```
src/
  data/        Nominatim、Overpass、投影、campus.json 转换与 Schema、IndexedDB 缓存、内置学校
  engine/      体素世界（32×32 区块）、体素化、mesher、LOD、Worker、材质图集、天空昼夜、物理、射线
  show/        烟花演出：链接格式、填写页、对时、时间表、烟花、声音、总控（只有打开演出链接才下载）
  smooth/      细腻画风：建筑、屋顶、地标、地面的平滑网格，树，材质
  weather/     太阳、月亮、星星、空间站的位置，季节，天气、海况、空气质量的请求和换算
  life/        校历和作息、铃声、行人路网、鸟的长相和习性、野花花期、航班（除铃声外都是纯函数）
  interior/    室内布局（plan.js 是纯函数）、家具模型、进出楼时的方块修改和还原
  landmarks/   .vox 解析、manifest 校验、放置与清场、按需加载
  app/         首页、校园视图、游览（角色、镜头、标签、小地图、搜索、截图）、人物模型和捏脸面板、开发者模式
data/
  schools/<id>/campus.json         内置学校
  schools/<id>/surroundings.json   可选：外围真实地形、海岸线、招牌环境（行道树树种、荷塘等）
  schools/<id>/district.json       可选：校外街区、公交站、校门
  schools/<id>/trees.json          可选：真实的树
  schools/<id>/nature.json         可选：附近的鸟和植物记录
  calendar/                        法定节假日、各校作息表
  sky/stars.json                   星表
  assets/                          Poly Haven 素材转成的小物件和材质
  landmarks/                       共享调色板、模板、各学校的地标
api/                               账号接口（Cloudflare Worker + D1），可选
worker/                            共享校园数据缓存（Cloudflare Worker + KV），可选
scripts/
  fetch-school.mjs                 预生成内置学校数据
  landmarks/                       地标、模板、调色板生成脚本（Python）
  surroundings.py                  生成外围地形
  district.py trees.py nature.py   生成内置学校的校外街区、树、鸟和植物
  holidays.py                      更新节假日（国务院每年 11 月公布，每年跑一次）
  stars.py                         打包星表
  polyhaven.py                     把 Poly Haven 模型和材质转成方块风格
docs/landmark-spec.md              地标模型规范
tests/                             vitest 单元测试；tests/browser/ 是 Playwright 浏览器冒烟测试
```

主要设计：

- **按需下载**：首页只下载搜索要用的代码（约 20 KB）。Three.js、数据校验和生成校园的代码等打开学校时才下载（`src/main.js` 的 `loadEngine`），捏脸面板和高校别名表也是用到才下载。
- **坐标**：以学校中心为原点的局部投影，x 向东、z 向南、y 向上，单位米。OSM 数据和地标 manifest 用同一个投影，所以能对齐。
- **方块 = 调色板编号**：世界里每个方块就是共享调色板（`data/landmarks/palette.json`）的编号，编号段决定类型（草、砖、玻璃、发光窗户……）。自动生成的建筑和 `.vox` 地标共用一套材质和光照。
- **区块**：32×32 的列，高度按需增长；网格在 Web Worker 里生成，近景带环境光遮蔽，远处换成 2 倍降采样的低细节网格。
- **细腻画风（`src/smooth/`）**：不是给方块磨皮，而是回到原始数据重新建模，所以斜墙不会有台阶。
  - 普通建筑（`buildings.js`）：OSM 轮廓直接挤出墙面，坡屋顶用半平面裁剪求出每个坡面，L、T、U 形的楼拆成几个矩形各盖一个；窗户不占三角形，由着色器按视线算出窗洞深度。
  - 地标（`volume.js`）：在 `.vox` 自己的坐标系里合并面，再整体旋转；玻璃往里缩，阶梯状的屋顶和穹顶做有约束的平滑（每个角点最多移动 0.55 格，外形不走样）。
  - 地面（`ground.js`）：草地、广场、道路按矢量轮廓铺在同一平面上，用深度偏移分层。
  - 树（`trees.js`）：近处是叶簇，远处按 128 米一块换成简化球团，用实例化绘制。
  - 碰撞、室内和小地图仍用体素世界，所以斜墙附近的碰撞和看到的墙面最多差半米左右。

## 添加学校

用户在首页搜索任何学校都能直接生成。要把一所学校做成**内置示例**（离线可用）：

```bash
node scripts/fetch-school.mjs <id> "<学校名称>"        # 例如：node scripts/fetch-school.mjs zju "浙江大学"
```

然后在 `src/data/builtinSchools.js` 的 `BUILTIN_SCHOOLS` 里加一行。默认最大范围 3 km × 3 km，超出时以中心裁剪（`--max-extent` 可调）。Overpass 访问受限的环境可以用 `--query-only` 先生成查询，在别处下载后用 `--raw <文件>` 离线转换。

## 开发者须知：添加地标

自己做的模型按规范放进去就会自动生效，不用改代码。完整规范见 [docs/landmark-spec.md](docs/landmark-spec.md)。

**步骤**

1. 用 MagicaVoxel 打开 `data/landmarks/template.vox`（调色板已设好）。1 体素 = 1 米，正门朝 -Y，最底层 z=0 是地面层。辅助模型 `_guide` 标出了原点和正门方向，保存前可以删掉或保留（加载时会忽略）。
2. 保存为 `data/landmarks/<学校id>/<地标id>.vox`（≤ 1 MB，单个模型 ≤ 256³，大建筑可拆成多个模型拼接）。
3. 打开这所学校，按 **F3**，点击要替换的建筑，可以看到它的中心经纬度和朝向；点「复制为地标配置」，得到一条 manifest 记录。
4. 把这条记录粘贴进同一个文件夹的 `manifest.json` 的 `landmarks` 数组，改好 `file`，必要时调整 `heading`（正门不朝南时加 90/180/270）和 `offset`。
5. 在 `manifest.json` 顶层写上学校的 OSM 编号，例如 `"osm": "relation/7469216"`。**在线搜索打开的学校 id 是 OSM 编号（如 `r7469216`），不是文件夹名，只有写了 `osm` 才能对上。**
6. 刷新页面检查：F3 里能看到地标的对齐框（青色）、锚点（黄色）和被清除的建筑（红色），控制台会提示不符合规范的地方。

**程序怎么处理**

- **定位**：先按 OSM 数据生成体素世界，再读 manifest，用和 OSM 相同的投影（学校中心为原点）把锚点经纬度换算成世界坐标，加上 `offset`，按 `heading` 旋转模型。`heading` 是从正北顺时针的角度（模型 +Y 指向的方位），0 = 正门朝南。
- **清场覆盖**：自动生成的建筑里，占地被地标覆盖超过 30% 的整栋删除，再写入地标的方块。阈值可以在每条记录里用 `clearOverlap` 调（0–1）。
- **风格一致**：地标和自动生成的建筑共用同一套调色板、材质和光照。
- **按需加载**：只有打开这所学校时才会下载它的地标文件。

两所内置学校的地标是用脚本建模的，改完 `scripts/landmarks/tsinghua.py` 或 `ouc_west.py` 后运行 `npm run landmarks` 重新生成。写法见规范里的「用脚本建模」。

## 部署

**网站部署在 GitHub Pages**，地址是 https://gtaschool.tech ：合并到 `main` 就会自动发布，不用手动运行命令。

**账号和聊天室接口部署在 Cloudflare**：`api/` 有改动时，合并到 `main` 会自动更新数据库、部署 Worker（`.github/workflows/api.yml`），设置见 [api/README.md](api/README.md) 的「自动部署」。

站点本身是纯静态的。可以另外部署一个可选的共享缓存 Worker（Cloudflare 免费额度，和网站分开部署），让大家打开同一所学校时不必每次都排队等 Overpass，见 [worker/README.md](worker/README.md)；不部署时网站照常直连 Overpass。

浏览器会把下载过的学校连同原始 OSM 数据一起存在本地（IndexedDB）。以后改了转换规则（`CONVERTER_VERSION` 加 1），再打开这些学校会在本地自动重算，不用重新下载。

### GitHub Pages 的设置

`.github/workflows/pages.yml` 在每次推送到 `main` 时自动检查代码、测试、构建、用浏览器打开一遍，都通过才发布；开 PR 时只检查不发布（自定义域名在根路径，构建时 `BASE_PATH=/`；`public/CNAME` 写着域名）。第一次使用需要在仓库 Settings → Pages 里把 Source 设为 **GitHub Actions**，并在 Custom domain 填 `gtaschool.tech`、勾选 Enforce HTTPS。DNS 里给 `gtaschool.tech` 配置指向 GitHub Pages 的记录（根域名用 A/ALIAS 记录，见 GitHub 文档）。

## 技术栈

Three.js · Vite · Web Worker · IndexedDB · ajv（JSON Schema）· vitest · Playwright · ESLint · Prettier · MagicaVoxel `.vox` · Python（numpy、Pillow，生成地标）

## 数据来源和许可

- 地图数据来自 [OpenStreetMap](https://www.openstreetmap.org/copyright)，© OpenStreetMap contributors，按 [ODbL](https://opendatacommons.org/licenses/odbl/) 许可提供。界面右下角和截图里都有标注。由 OSM 生成的 `data/schools/*/campus.json` 同样适用 ODbL。
- 学校搜索使用 [Nominatim](https://nominatim.org/)，遵守其[使用规则](https://operations.osmfoundation.org/policies/nominatim/)：只在提交搜索时请求、每秒最多 1 次、带标识（浏览器自动发送 Referer，脚本设置 User-Agent）。
- 校园要素来自 [Overpass API](https://overpass-api.de/)。
- 天气、海况和空气质量来自 [Open-Meteo](https://open-meteo.com/)（[CC BY 4.0](https://open-meteo.com/en/license)）。免费接口只限非商业使用，网站如果开始盈利需要换成付费方案，见其[条款](https://open-meteo.com/en/terms)。只发送学校的大致坐标，不发送用户位置。
- 外围地形来自 [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)（Mapzen / AWS Open Data，含 SRTM、GMTED2010 等公开高程数据，[署名要求](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)）。
- 校外街区来自 [Overture Maps](https://overturemaps.org/)（ODbL），其中东亚建筑轮廓来自 [Zenodo 8174931](https://zenodo.org/records/8174931)（CC BY 4.0）。`data/schools/*/district.json` 同样适用 ODbL。
- 清华的树来自 [Meta 和世界资源研究所的全球树冠高度图 v2](https://registry.opendata.aws/dataforgood-fb-forests/)（CC BY 4.0）。
- 鸟和植物的种类、记录次数来自 [iNaturalist](https://www.inaturalist.org/) 的观察记录，不使用照片。非内置学校打开时只发送约 1 公里精度的学校坐标。
- 空间站轨道来自 [CelesTrak](https://celestrak.org/)，航班来自 [adsb.lol](https://www.adsb.lol/)（ODbL）。
- 星表来自 [d3-celestial](https://github.com/ofrohn/d3-celestial)（BSD-3-Clause），节假日来自 [holiday-cn](https://github.com/NateScarlet/holiday-cn)（MIT），轨道计算用 [satellite.js](https://github.com/shashwatak/satellite-js)（MIT），许可证全文见 `public/third-party-licenses.txt`。
- 庭院灯、野餐桌、盆栽、礁石、浮标模型和草地、沙子、树皮等材质由 [Poly Haven](https://polyhaven.com/license) 的 CC0 素材转成。
- 其余材质、人物、地标模型均为本项目原创；模型中不包含校徽或学校 Logo。
