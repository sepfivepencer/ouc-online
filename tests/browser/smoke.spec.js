import { expect, test } from '@playwright/test';
import { restBetweenFrames } from './slowGpu.js';

/** 首页最多下载这么多 JS。three.js 有 500 KB，误把它放回首页就会超出 */
const HOME_JS_LIMIT = 150_000;

/** 把当前画面缩小后数一数有多少种颜色：全黑或一片空白时只有几种 */
const countColors = () =>
  new Promise((resolve) =>
    requestAnimationFrame(() => {
      const small = document.createElement('canvas');
      small.width = 64;
      small.height = 40;
      const ctx = small.getContext('2d');
      ctx.drawImage(document.querySelector('#viewport canvas'), 0, 0, 64, 40);
      resolve(new Set(new Uint32Array(ctx.getImageData(0, 0, 64, 40).data.buffer)).size);
    }),
  );

/** 数一数多重采样缓冲解析了几次，其中几次带着模板。带模板的在 Windows 上要搬回 CPU 算，很慢 */
const countResolves = () => {
  const proto = WebGL2RenderingContext.prototype,
    blit = proto.blitFramebuffer;
  window.resolves = { all: 0, stencil: 0 };
  proto.blitFramebuffer = function (...args) {
    window.resolves.all++;
    if (args[8] & this.STENCIL_BUFFER_BIT) window.resolves.stencil++;
    return blit.apply(this, args);
  };
};

test('打开首页，进入清华大学，再回到首页', async ({ page, baseURL }) => {
  // 断开外部网络：天气、航班等服务出故障时不该影响测试，内置学校本来就能离线打开
  await page.route(
    (url) => url.origin !== baseURL,
    (route) => route.abort(),
  );
  await page.routeWebSocket(/\/rooms\//, () => {}); // 聊天室也不要连到真的服务器
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && new URL(msg.location().url || baseURL).origin === baseURL) errors.push(msg.text());
  });

  await page.addInitScript(countResolves);
  await page.addInitScript(restBetweenFrames);
  await page.goto('/');
  await expect(page.locator('#builtin-list')).toContainText('清华大学');
  // 打包时配置了账号服务的话，首页会先弹出登录框
  if (await page.locator('#account-section').isVisible()) {
    await page.getByRole('dialog', { name: '登录' }).getByRole('button', { name: '关闭' }).click();
  }
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((r) => r.name.endsWith('.js'))
      .reduce((sum, r) => sum + r.decodedBodySize, 0),
  );
  expect(js, '首页下载的 JS（字节）').toBeGreaterThan(0);
  expect(js, '首页下载的 JS（字节）').toBeLessThan(HOME_JS_LIMIT);

  await page.getByRole('button', { name: /清华大学/ }).click();
  await expect(page.locator('.tour-hud')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#busy')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#campus-name')).toHaveText('清华大学');
  expect(await page.evaluate(countColors), '3D 画面里的颜色数').toBeGreaterThan(50);
  const resolves = await page.evaluate(() => window.resolves);
  expect(resolves.all, '解析多重采样缓冲的次数').toBeGreaterThan(0);
  expect(resolves.stencil, '其中带模板的次数').toBe(0);

  // 自己选了天气：提示只有自己看到，点「回到实时」就恢复
  await page.getByTitle('天气、季节和此刻的校园').click();
  const mine = page.getByText('只有你自己看到');
  await expect(mine).toBeHidden();
  await page.getByRole('button', { name: '🌨 雪' }).click();
  await expect(mine).toBeVisible();
  await page.getByRole('button', { name: '回到实时' }).click();
  await expect(mine).toBeHidden();
  await expect(page.getByRole('button', { name: '📡 实时', exact: true })).toHaveClass(/active/);

  await page.locator('#btn-home').click();
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#viewport canvas')).toHaveCount(0);
  expect(errors, '控制台报错').toEqual([]);
});
