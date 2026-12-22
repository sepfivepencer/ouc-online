import { expect, test } from '@playwright/test';

test('打开分享链接，看到朋友的角色站在校园里', async ({ page, baseURL }) => {
  // 内置学校不用联网也能打开，断开外部网络免得受别的服务影响
  await page.route(
    (url) => url.origin !== baseURL,
    (route) => route.abort(),
  );
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/?s=ouc-west&a=QAEAAIICHX&p=35.77308_120.02890_278');
  await expect(page.locator('.tour-hud')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#busy')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#campus-name')).toContainText('中国海洋大学');
  await expect(page.locator('.label', { hasText: '朋友的角色' })).toBeVisible();

  // 回到首页后网址恢复正常，刷新不会又打开它
  await page.locator('#btn-home').click();
  await expect(page).toHaveURL(`${baseURL}/`);
  expect(errors, '页面报错').toEqual([]);
});
