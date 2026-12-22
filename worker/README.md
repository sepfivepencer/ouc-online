# 共享校园数据缓存（可选）

第一个人打开某所学校时，Worker 替他去 Overpass 下载原始数据并存进 Cloudflare KV；之后所有人打开同一所学校都直接读这份缓存，不再排队等 Overpass。
没配置这个 Worker 时，网站照常直连 Overpass，功能不受影响。

- 只能按参数读取（`GET /osm?bbox=…&area=…`），没有上传接口，别人没法往缓存里塞假数据。
- Worker 自己拼查询语句，不会变成任意查询的开放代理；范围超过约 5 km 直接拒绝。
- 只缓存检查过的数据（是 Overpass 的 JSON、没有运行错误、至少有一栋建筑）。
- `GET /planes?lat=…&lon=…` 转发学校附近的航班（adsb.lol 不允许网页直接读）：坐标取整到半度，同一格三分钟内只问一次。没部署新版 Worker 时网站上就没有飞机，其他功能不受影响。
- 缓存 60 天后过期；过期后 Overpass 又下载失败时，先返回旧数据。满 120 天没有更新的数据由 KV 自动删除，免得占满空间。
- 范围向外对齐到 0.001 度（约 100 米）的格子再当缓存的键，边界数据小有出入时仍是同一份缓存；多下载的一圈由网站按原来的范围裁掉。
- 改了 `src/data/overpass.js` 里的查询语句时，把 `QUERY_VERSION` 加 1，旧缓存自然作废。

## 免费额度（2026-12 查询）

| 项目 | 免费额度 | 本项目大约用量 |
| --- | --- | --- |
| Workers 请求 | 每天 10 万次 | 每打开一所学校 1 次 |
| Workers CPU | 每次 10 ms | 不解析 JSON，只检查头尾，远低于上限 |
| KV 读取 | 每天 10 万次 | 每次命中 1 次 |
| KV 写入 | 每天 1000 个不同的键 | 每所新学校 1 次；用完后当天不再缓存新学校，数据照常返回 |
| KV 存储 | 共 1 GB，单个值最多 25 MiB | 一所学校通常几 MB，约可存一两百所；超过 25 MiB 的学校不进缓存，网站自动改为直连 |

不需要绑定信用卡。超出免费额度时请求会失败，网站会自动退回直连 Overpass，不会产生费用。

## 防止别人刷额度

- **限流**：同一个 IP 每分钟最多让 Worker 重新下载 10 次，超过返回 429，网站会自动改为直连 Overpass。已经缓存的学校不计数，所以很多人共用一个 IP 的校园网不受影响。规则写在 `wrangler.toml` 的 `[[ratelimits]]` 里，随 `wrangler deploy` 生效，不用在 Cloudflare 后台设置。（后台的 Rate Limiting 规则只能加在自己的域名上，管不到 `workers.dev` 地址。）
- **只给自己的网站用**：别的网页来请求直接返回 403。允许的来源写在 `core.js` 的 `ALLOWED_ORIGINS`，换域名时要一起改。

这些是减速带，不是围墙：来源可以伪造，限流也是每个 Cloudflare 机房分开计数的。真被刷满时，最坏的结果是当天不再缓存新学校，网站照常能用。

## 第一次部署（Mac，约 10 分钟）

需要：一个 Cloudflare 免费账号（[注册](https://dash.cloudflare.com/sign-up)），Mac 上装了 Node.js 22.19 或更新版本（wrangler 的要求）。

1. **打开终端**：按 ⌘+空格，输入「终端」或 `Terminal`，回车。下面每一行命令都粘贴到这个窗口里，按回车执行。
2. **检查 Node**：`node -v`，显示 `v22.19…` 或更大的数字即可；版本太旧就去 [nodejs.org](https://nodejs.org) 装 LTS 版。
3. **下载代码并进入 worker 目录**：

   ```bash
   cd ~/Downloads
   git clone https://github.com/sepfivepencer/ouc-online.git ouc-online-cache
   cd ouc-online-cache/worker
   ```

   第一次用 git 时 macOS 可能弹窗要求安装「命令行开发者工具」，点「安装」，装完再执行一遍。
4. **登录 Cloudflare**：`npx wrangler login`。问 `Ok to proceed?` 时输入 `y` 回车；浏览器会打开授权页，点 **Allow**；终端出现 `Successfully logged in` 即可。
5. **创建 KV**：`npx wrangler kv namespace create CAMPUS_CACHE`。输出里有一行 `"id": "0f2a…"`（一串 32 位字母数字）。如果问是否帮你写进配置文件，输入 `n`。仓库里的 `wrangler.toml` 只放了占位符 `REPLACE_WITH_KV_ID`，因为每个 Cloudflare 账号的 id 都不同。把 id 填进去（把 `你的id` 换成那串字符，引号保留；这个改动只留在自己电脑上，不要提交）：

   ```bash
   sed -i '' 's/REPLACE_WITH_KV_ID/你的id/' wrangler.toml
   grep '^id' wrangler.toml
   ```

   第二行应显示 `id = "0f2a…"`。
6. **部署**：`npx wrangler deploy`。第一次会让你给自己起一个 workers.dev 子域名（英文小写即可）。成功后最后几行有地址，形如 `https://ouc-online-cache.<子域名>.workers.dev`。在浏览器打开 `<地址>/health`，看到 `{"ok":true,"queryVersion":2}` 就成功了。
7. **让网站用上它**：打开 GitHub 仓库页 → **Settings** → 左栏 **Secrets and variables** → **Actions** → 上方 **Variables** 标签 → **New repository variable**。Name 填 `CACHE_URL`，Value 填上一步的地址（结尾不要 `/`），点 **Add variable**。之后每次网站重新发布都会带上它；想马上生效，就在 **Actions** → “Deploy to GitHub Pages” → **Run workflow** 手动跑一次。

本地开发时也可以在仓库根目录建一个 `.env.local`，写入 `VITE_CACHE_URL=https://…workers.dev`。

## 更新已经部署过的 Worker

仓库里 `worker/` 有改动时，在终端里执行（`git stash` 先收起自己填的 KV id，拉完新代码再放回来）：

```bash
cd ~/Downloads/ouc-online-cache
git stash && git pull && git stash pop
cd worker && grep '^id' wrangler.toml
npx wrangler deploy
```

`grep` 那一行应显示自己的 id，不是占位符。部署输出里有 `env.MISS_LIMITER (10 requests/60s)`，就说明限流也生效了。

**`ouc-online-cache` 文件夹已经删掉了**：重新下载代码，再把原来的 id 查出来填回去，不用新建 KV。

```bash
cd ~/Downloads
git clone https://github.com/sepfivepencer/ouc-online.git ouc-online-cache
cd ouc-online-cache/worker
npx wrangler kv namespace list
```

输出里标题含 `CAMPUS_CACHE` 的那一条，`id` 就是原来的 id。按上面「第一次部署」第 5 步的 `sed` 命令填进去，再执行 `npx wrangler deploy`。

**检查航班转发**：打开 `<地址>/planes?lat=36&lon=120`，应看到 `{"at":…,"planes":[…]}`。adsb.lol 不登录时每个出口 IP 每天限 500 次，偶尔拿不到数据是正常的。

## 本地测试

```bash
cd worker
npx wrangler dev --local     # http://localhost:8787/health
```

单元测试在 `tests/sharedCache.test.js`，随 `npm test` 一起跑。
