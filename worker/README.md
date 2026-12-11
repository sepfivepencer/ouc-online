# 共享校园数据缓存（可选）

第一个人打开某所学校时，Worker 替他去 Overpass 下载原始数据并存进 Cloudflare KV；之后所有人打开同一所学校都直接读这份缓存，不再排队等 Overpass。
没配置这个 Worker 时，网站照常直连 Overpass，功能不受影响。

- 只能按参数读取（`GET /osm?bbox=…&area=…`），没有上传接口，别人没法往缓存里塞假数据。
- Worker 自己拼查询语句，不会变成任意查询的开放代理；范围超过约 5 km 直接拒绝。
- 只缓存检查过的数据（是 Overpass 的 JSON、没有运行错误、至少有一栋建筑）。
- 缓存 60 天后过期；过期后 Overpass 又下载失败时，先返回旧数据。
- 改了 `src/data/overpass.js` 里的查询语句时，把 `QUERY_VERSION` 加 1，旧缓存自然作废。

## 免费额度（2026-12 查询）

| 项目 | 免费额度 | 本项目大约用量 |
| --- | --- | --- |
| Workers 请求 | 每天 10 万次 | 每打开一所学校 1 次 |
| Workers CPU | 每次 10 ms | 不解析 JSON，只检查头尾，远低于上限 |
| KV 读取 | 每天 10 万次 | 每次命中 1 次 |
| KV 写入 | 每天 1000 个不同的键 | 每所新学校 1 次 |
| KV 存储 | 共 1 GB，单个值最多 25 MiB | 一所学校通常几 MB，约可存一两百所；超过 25 MiB 的学校不进缓存，网站自动改为直连 |

不需要绑定信用卡。超出免费额度时请求会失败，网站会自动退回直连 Overpass，不会产生费用。

## 第一次部署（约 10 分钟）

1. 注册并登录 [Cloudflare](https://dash.cloudflare.com/sign-up)（免费账号即可）。
2. 在本机终端里，进入仓库的 `worker` 目录并登录：

   ```bash
   cd worker
   npx wrangler login
   ```

3. 创建 KV 命名空间：

   ```bash
   npx wrangler kv namespace create CAMPUS_CACHE
   ```

   输出里有一行 `id = "……"`，把它填进 `worker/wrangler.toml` 里的 `REPLACE_WITH_KV_ID`。

4. 部署：

   ```bash
   npx wrangler deploy
   ```

   输出最后会给出地址，形如 `https://ouc-online-cache.<你的子域名>.workers.dev`。在浏览器打开 `<地址>/health`，看到 `{"ok":true,…}` 就成功了。

5. 让网站用上它：GitHub 仓库 → Settings → Secrets and variables → Actions → **Variables** → New repository variable，名字填 `CACHE_URL`，值填上一步的地址（不要末尾的 `/`）。然后在 Actions 里重新运行一次 “Deploy to GitHub Pages”。

本地开发时也可以在仓库根目录建一个 `.env.local`，写入 `VITE_CACHE_URL=https://…workers.dev`。

## 本地测试

```bash
cd worker
npx wrangler dev --local     # http://localhost:8787/health
```

单元测试在 `tests/sharedCache.test.js`，随 `npm test` 一起跑。
