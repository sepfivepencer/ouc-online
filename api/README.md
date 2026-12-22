# 账号和聊天室接口（可选）

登录后把角色和去过的学校存在云端，换设备还在；每所学校有一个聊天室，互相加了好友可以私聊。Cloudflare Worker 写接口，D1（Cloudflare 的 SQL 数据库）存数据，Durable Objects（能一直保持连接的 Worker）做聊天室的房间和私聊的收件箱，和 `worker/` 的地图缓存分开部署，互不影响。
没部署时首页不显示「账号」一栏，校园里也没有聊天按钮，其他功能不变。

| 接口 | 作用 |
| --- | --- |
| `GET /auth/github` | 跳去 GitHub 登录 |
| `GET /auth/github/callback` | GitHub 跳回来：核对、建立登录状态，再回到网站 |
| `POST /auth/email` | 往邮箱发 6 位验证码 |
| `POST /auth/email/verify` | 核对验证码，建立登录状态 |
| `GET /me` | 用户名、昵称、角色、去过的学校；没登录时是 `{"user":null}` |
| `PUT /me/avatar` | 保存角色，内容是 `{"avatar":"QAEAAIICHX"}` |
| `PUT /me/nickname` | 起昵称或改昵称，内容是 `{"nickname":"小海"}`，不能和别人重名 |
| `POST /me/schools` | 记下去过的学校，一次可以传多所；第一次登录时用来合并这台设备上的记录 |
| `POST /auth/logout` | 退出登录 |
| `DELETE /me` | 删除账号和云端的全部数据 |
| `GET /rooms/r7469216` | 连进这所学校的房间（WebSocket），聊天和看到别人走动都靠它。编号是学校的 OSM 编号 |
| `GET /friends` | 好友和未读数、想加我的人、我想加的人 |
| `PUT /friends/用户编号` | 加好友；对方已经想加我的话，就是答应 |
| `DELETE /friends/用户编号` | 取消申请、拒绝申请或删除好友。后两种对方不能再加我，除非我去加 TA |
| `GET`、`POST /friends/用户编号/messages` | 读私聊、发一条，内容是 `{"text":"在吗"}` |
| `PUT /friends/用户编号/read` | 记下读到哪一条，内容是 `{"id":12}` |
| `GET /inbox` | 连上自己的收件箱（WebSocket），只收不发 |
| `GET /health` | 部署后自查 |

聊天室连上以后，前端可以发 `say`（发言）、`report`（举报）、`remove`（撤回或删除）、`mute`（禁言）；房间会发回 `hello`（最近 50 条消息和在线的人）、`said`、`removed`、`people`、`reported`、`error`。代码在 `room.js`。

同一个连接也用来互相看到：前端连上后发 `appear`（角色和位置），走动时每 0.25 秒发一次 `move`；没有别人在或者站着不动时不发。房间把它们转发给其他人，有人离开时发 `left`，新来的人从 `hello` 里的 `others` 看到大家。位置只记在连接上，不写数据库。位置的写法在 `src/app/crowd.js`。

私聊分两步：`friends.js` 先把消息存进 D1，再通知双方的收件箱（`inbox.js`，每个用户一个），由它推给这个人开着的网页，所以两个人在不同学校也能马上收到。推送是 `friends`（好友或申请变了）和 `direct`（来了一条私聊）。对方不在线也没关系，下次打开时会读到。

## 存了什么

- GitHub 登录：编号和用户名。登录时不申请任何权限，看不到邮箱和仓库。
- 邮箱登录：只存邮箱的带密钥哈希，用来认出是同一个人，还原不出邮箱。名字是随机的「同学 1234」。
- 发验证码的记录（邮箱和 IP 的哈希、次数）：用来限制发送次数，满一天后删掉。
- 角色的 10 个字符，去过的学校（最多 50 所）和时间。
- 登录凭证的哈希，不是凭证本身：数据库泄露了，也没法拿它冒充用户。
- 昵称，和聊天室里说过的话。一所学校的最后一个人离开 5 分钟后，这一轮的消息全部清掉（`room.js` 里的 `EMPTY_FOR`）；一轮最多留 200 条左右。被撤回、删除的直接从数据库删掉。
- 好友关系，和好友之间的私聊。每两个人只留最近 200 条左右，删除好友时一起删掉。**私聊没有加密**，能打开这个数据库的人看得到，隐私说明里也写了。
- 用户可以在首页自己删除账号，云端和这个账号有关的数据会一起删掉。

同一个人用 GitHub 和邮箱登录，目前是两个账号。

给用户看的版本在 `public/privacy.html`，存的数据有变化时要一起改。

表的定义在 `migrations/`，按编号顺序执行。以后要改表，新建下一个编号的文件，不要改已经执行过的文件。

## 第一次部署（Mac，约 25 分钟）

需要：Cloudflare 账号，Node.js 22.19 或更新版本（`node -v` 查看）。

### 1. 检查域名已经在 Cloudflare

打开 [Cloudflare 后台](https://dash.cloudflare.com)，`gtaschool.tech` 应显示 **Active**，并且 https://gtaschool.tech 能正常打开。还是 Pending 就先等它变，后面的步骤都要用到。

### 2. 建数据库

打开「终端」，一行一行执行：

```bash
cd ~/Downloads
git clone https://github.com/sepfivepencer/ouc-online.git gtaschool-api
cd gtaschool-api/api
npx wrangler login
npx wrangler d1 create gtaschool-db
```

最后一条会输出 `database_id`（一串带横线的字符）。问要不要帮你写进配置文件时，输入 `n`。

把 `wrangler.toml` 里的 `REPLACE_WITH_D1_ID` 换成它（引号保留）：

```bash
sed -i '' 's/REPLACE_WITH_D1_ID/你的id/' wrangler.toml
grep database_id wrangler.toml
```

这个 id 不是密钥。改动留在这台电脑上就行，以后 `git pull` 不会冲掉它；换了电脑，用 `npx wrangler d1 list` 查到再填一次。

然后建表，问是否继续时输入 `y`：

```bash
npx wrangler d1 migrations apply gtaschool-db --remote
```

看到每个 `.sql` 文件后面都是 ✅ 就成功了。

### 3. 部署

```bash
npx wrangler deploy
```

它会自动给 `api.gtaschool.tech` 加好 DNS 记录和 HTTPS 证书。如果因为 `ratelimits` 报错，把 `wrangler.toml` 里 `[[ratelimits]]` 那一段删掉再试，只是少了限流。

### 4. 注册 GitHub 应用

打开 [Register a new OAuth app](https://github.com/settings/applications/new)，填：

| 栏目 | 内容 |
| --- | --- |
| Application name | `gtaschool.tech` |
| Homepage URL | `https://gtaschool.tech` |
| Redirect URI（旧版页面叫 Authorization callback URL） | `https://api.gtaschool.tech/auth/github/callback` |

**Allow wildcard matching** 和 **Enable Device Flow** 不要勾。**Expire user access tokens** 默认勾着，保持不变：登录时只用一次 GitHub 给的凭证来读用户名，用完就丢，过期没有影响。

其他留空，点 **Register application**。在下一页复制 **Client ID**，再点 **Generate a new client secret** 复制密钥。密钥只显示这一次。

### 5. 开通发信服务（Resend）

1. 在 [resend.com](https://resend.com) 注册，免费版每天能发 100 封。
2. 左栏 **Domains** → **Add Domain**，填 `mail.gtaschool.tech`，地区选离中国最近的，例如东京。
3. 点 **Sign in to Cloudflare** 授权，它会自动加好 DNS 记录。等状态变成 **Verified**，一般几分钟。
4. 左栏 **API Keys** → **Create API Key**，权限选只能发信（Sending access），复制生成的密钥，只显示这一次。

### 6. 把密钥存进 Cloudflare

先生成一个随机密钥，用来给邮箱算哈希：

```bash
openssl rand -base64 32
```

**把它存进密码管理器，以后不要换。** 换了以后，用邮箱登录的人就找不回原来的账号了。

然后一条一条执行，每条都会让你粘贴对应的内容，粘贴时屏幕上不显示原文是正常的：

```bash
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_KEY
```

`EMAIL_KEY` 填刚才生成的那一串。**密钥不要发给任何人，也不要写进代码。** GitHub 或 Resend 的密钥不小心泄露了，就在它们的网站上删掉重新生成，再执行一次对应的命令。

### 7. 检查

打开 https://api.gtaschool.tech/health ，应看到 `{"ok":true,"db":true,"github":true,"email":true,"chat":true}`。

- `db` 是 `false`：第 2 步的建表没成功。
- `github` 或 `email` 是 `false`：第 6 步对应的密钥没存上。只差 `email` 时可以先上线，点邮箱登录会提示还没开通。
- 打不开：域名证书可能要等几分钟。

### 8. 让网站用上它

GitHub 仓库 → **Settings** → **Secrets and variables** → **Actions** → **Variables** → **New repository variable**：Name 填 `API_URL`，Value 填 `https://api.gtaschool.tech`（结尾不要 `/`）。然后在 **Actions** → “Deploy to GitHub Pages” → **Run workflow** 手动发布一次，首页就会出现「账号」一栏。

想先关掉登录功能，删掉这个变量再发布一次即可，云端数据不受影响。

## 更新

```bash
cd ~/Downloads/gtaschool-api
git stash        # 先收起填好的数据库 id
git pull
git stash pop    # 再放回来
cd api
grep database_id wrangler.toml                           # 应该是你的 id，不是 REPLACE_WITH_D1_ID
npx wrangler d1 migrations apply gtaschool-db --remote   # 没有新的迁移文件时什么也不做
npx wrangler deploy
```

先更新数据库再部署，顺序不要反。更新后打开 https://api.gtaschool.tech/health ，应全是 `true`。

## 管理聊天室

管理员按 GitHub 编号认，写在 `wrangler.toml` 的 `ADMIN_GITHUB_IDS` 里，改了要重新部署。**要用 GitHub 登录**，用邮箱登录的是另一个账号，不是管理员。

- 鼠标移到（手机上点一下）别人的消息，会多出「删除」和「禁言」。禁言 7 天，在所有学校都不能发言，说过的话也会全部删掉。
- 被举报的消息会标出次数，但要进到那所学校才看得到。3 个人举报后自动删除，人数在 `room.js` 开头改。
- 提前解除禁言：

```bash
npx wrangler d1 execute gtaschool-db --remote --command "UPDATE users SET muted_until = 0 WHERE nickname = '昵称'"
```

## 免费额度（2026-12 查询）

| 项目 | 免费额度 | 本项目大约用量 |
| --- | --- | --- |
| Workers 请求 | 每天 10 万次 | 登录过的人每次打开网站 1 次，改角色、进学校各 1 次 |
| D1 读取 | 每天 500 万行 | 每次打开网站几十行以内 |
| D1 写入 | 每天 10 万行 | 改一次角色或进一所学校几行，说一句话约 8 行（含以后删掉旧消息），全站每天约 1 万句；一条私聊约 6 行 |
| D1 存储 | 共 5 GB | 每个用户几 KB |
| 聊天请求（Durable Objects） | 每天 10 万次 | 进一次学校 1 次，有昵称的人再多 1 次；发给房间的消息每 20 条算 1 次；每条私聊 2 次。和别人在一起走路，一个人走 1 小时约 720 次，全站每天约 140 小时 |
| 聊天时长（Durable Objects） | 每天 13,000 GB-秒 | 没人说话、没人走动时房间和收件箱会休眠，不计时长；一直有人走动的房间，全站每天合计约 29 小时 |
| Resend 发信 | 每天 100 封，每月 3000 封 | 每次邮箱登录 1 封；代码里限制每天最多 95 封 |

超出后接口会报错，不会扣费。网站会提示连不上账号服务，角色先存在本地，恢复后自动同步。

## 安全上的几个做法

- **state 和 PKCE**：点登录时生成两个随机串存在 Cookie 里，回来时核对，别人没法骗你登进他的账号，截到授权码也用不了。
- **Cookie 用 `__Host-`、`HttpOnly`、`SameSite=Lax`**：网页脚本读不到，别的网站发来的请求也不带它。接口和网站要同属 `gtaschool.tech`，所以不能用 workers.dev 地址。
- **验证码限得很紧**：10 分钟过期，最多猜 5 次，用一次就作废。同一个邮箱一分钟一封、一天 5 封，同一个 IP 一天 30 封，免得有人拿它骚扰别人或刷光额度。数字在 `email.js` 开头改。
- **只认自己的网站**：会改数据的请求和聊天室的连接，来源不是 `https://gtaschool.tech` 一律拒绝。浏览器不会替 WebSocket 做跨域检查，所以这一步不能省。换域名时改 `wrangler.toml` 里的 `SITE` 和 `API`。
- **聊天内容一律当文字显示**，不当网页代码执行。每人每 10 秒最多说 5 句，一个连接请求太多会被断开，数字在 `room.js` 开头改。
- Safari 对这类 Cookie 最多保留 7 天，每次打开网站会重新计时，所以超过 7 天没来的 Safari 用户要重新登录，数据不会丢。

## 本地开发

再注册一个开发用的 GitHub 应用，callback 填 `http://localhost:8787/auth/github/callback`。在 `api/.dev.vars` 里写（这个文件不会提交）：

```
SITE=http://localhost:5173
API=http://localhost:8787
GITHUB_CLIENT_ID=…
GITHUB_CLIENT_SECRET=…
RESEND_API_KEY=…
EMAIL_KEY=随便写
```

```bash
cd api
npx wrangler d1 migrations apply gtaschool-db --local
npx wrangler dev                                   # http://localhost:8787/health
VITE_API_URL=http://localhost:8787 npm run dev     # 另开一个终端，在仓库根目录运行
```

用 Chrome 测试，Safari 在 `http://localhost` 上不收 `Secure` Cookie。单元测试在 `tests/api.test.js`、`tests/room.test.js`、`tests/account.test.js` 和 `tests/chatRoom.test.js`，随 `npm test` 一起跑。
