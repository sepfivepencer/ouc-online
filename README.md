# 海大西海岸 · 3D 数字校园（ouc.online）

中国海洋大学西海岸校区学生线上社区。主画面是按卫星图校准的 Three.js 3D 校园，右上角是社区功能。

## 功能

- 🏫 **3D 校园**：30 余座建筑，搜索、分类筛选、点击飞跃定位、昼夜切换；`?b=<建筑id>` 直达链接（如 `?b=learning-complex`）；手机端抽屉列表 + 底部弹层
- 💬 **校园社区**：7 个版块，发帖、评论、点赞、搜索、最新/最热排序；帖子可关联 3D 建筑
- 📅 **校园活动**：日/周/月日历，同学提交活动（最多 3 张海报，自动压缩），管理员审核后上线；建筑标签上显示 📌 活动数，可一键飞到活动地点
- 🛡️ **管理员**：第一个注册的账号自动成为管理员，可审核活动、置顶/删除帖子和评论
- 👤 **个人中心**：昵称、简介、头像颜色，我的帖子、我的活动
- 🐚 **小游戏「赶海拾贝」**：30 秒点贝壳，带排行榜

## 运行

需要 Node.js 22.5 及以上。后端零依赖（内置 `node:sqlite`），前端用 Vite 打包。

```bash
npm install
npm run dev      # 开发：同时启动后端(3000) 和前端(5173)，打开 http://localhost:5173
npm run build    # 打包前端到 dist/
npm start        # 生产：node server.js 托管 dist/ 和 /api，打开 http://localhost:3000
```

环境变量：`PORT`（默认 3000），`DATA_DIR`（数据库目录，默认 `./data`）。

## 目录结构

```
server.js                   HTTP 服务 + JSON API + SQLite，托管 dist/
web/                        前端（Vite 根目录）
  index.html                页面骨架：HUD、建筑列表、详情卡片、社区面板
  public/img/buildings/     建筑实景图（WebP，文件名 = 建筑 id）
  src/main.js               入口：带进度地组装 3D 场景、界面和社区
  src/data/campusData.js    建筑与路网数据（前后端共用：建筑 id 即帖子/活动的地点 id）
  src/core/                 舞台、相机飞行、点击拾取、?b= 直达链接
  src/world/                海域、水系、沙滩、路网、行道树
  src/buildings/            建筑生成；styles/ 下每种建筑一个建模文件
  src/ui/                   建筑列表、详情卡片、视图工具、加载进度
  src/community/            社区功能：路由、接口、各面板（社区/活动/账号/小游戏/设置）
  src/styles/               样式
tools/
  dev.mjs                   开发模式启动脚本
  optimize-images.sh        原图 -> WebP（原图放本机 reference/，不进仓库）
  fetch_osm_3d.py           从 OpenStreetMap 拉取建筑轮廓（可选）
```

## 新增或精细化一栋建筑

1. 在 `web/src/buildings/styles/` 新建文件，导出 `buildXxx(group, b, { mainMat, tagMesh })`。
2. 在 `web/src/buildings/registry.js` 登记 style 名。
3. 在 `web/src/data/campusData.js` 把该建筑的 `style` 改成新名字。新增建筑时它会自动成为可选的帖子/活动地点。
4. 有实景图就放进本机 `reference/`，在 `tools/optimize-images.sh` 加一行映射，再运行 `npm run images`。

## 部署

任何能跑 Node 22 的服务器（如腾讯云/阿里云轻量服务器）：`npm install && npm run build && npm start`，用 Nginx 反代到 ouc.online，并保证 `data/` 目录持久化。国内服务器使用自有域名需要 ICP 备案。

> 建筑位置按卫星图校准，模型为示意。本站为学生自发项目，与学校官方无关。
