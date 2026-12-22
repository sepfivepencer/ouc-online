import { expect, test } from '@playwright/test';

const popup = (page) => page.getByRole('dialog', { name: '登录' });

/** 断开外部网络，用假的账号服务。验证码是 123456 */
async function fakeApi(page, baseURL) {
  let user = null;
  await page.route(
    (url) => url.origin !== baseURL,
    (route) => {
      const { pathname } = new URL(route.request().url());
      const json = (body, status = 200) =>
        route.fulfill({
          status,
          json: body,
          headers: { 'Access-Control-Allow-Origin': baseURL, 'Access-Control-Allow-Credentials': 'true' },
        });
      if (pathname === '/auth/email') return json({ ok: true });
      if (pathname === '/auth/email/verify') {
        if (route.request().postDataJSON().code !== '123456') return json({ error: '验证码不对' }, 400);
        user = { name: '同学 1234' };
        return json({ ok: true });
      }
      if (pathname === '/me') return json({ user, avatar: null, schools: [] });
      return route.abort();
    },
  );
}

test.beforeEach(async ({ page, baseURL }) => {
  await fakeApi(page, baseURL);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /清华大学/ })).toBeAttached();
  // 打包时没配置 VITE_API_URL 就没有登录功能
  test.skip(await page.locator('#account-section').isHidden(), '没有配置账号服务');
});

test('首页主动弹出登录框，叉掉后刷新不再弹', async ({ page }) => {
  await expect(popup(page)).toBeVisible();
  await popup(page).getByRole('button', { name: '关闭' }).click();
  await expect(popup(page)).toBeHidden();

  await page.reload();
  await expect(page.locator('#account-section').getByRole('button', { name: '用邮箱登录' })).toBeVisible();
  await expect(popup(page)).toBeHidden();
});

test('在弹窗里用邮箱登录', async ({ page }) => {
  await popup(page).getByRole('button', { name: '用邮箱登录' }).click();
  await popup(page).getByLabel('邮箱').fill('a@example.com');
  await page.keyboard.press('Enter');
  const code = popup(page).getByLabel('验证码');
  await code.fill('000000');
  // 填到一半时点到弹窗外面，不会关掉
  await page.mouse.click(5, 5);
  await page.locator('.login-modal').getByRole('button', { name: '登录', exact: true }).click();
  await expect(popup(page).getByRole('alert')).toHaveText('验证码不对');

  await code.fill('123456');
  await page.keyboard.press('Enter');
  await expect(popup(page)).toBeHidden();
  await expect(page.locator('#account-body')).toContainText('已登录：同学 1234');

  await page.reload();
  await expect(page.locator('#account-body')).toContainText('已登录：同学 1234');
  await expect(popup(page)).toBeHidden();
});

test('从 GitHub 回来没登录成功，弹窗里说明原因', async ({ page }) => {
  await popup(page).getByRole('button', { name: '关闭' }).click();
  await page.goto('/?login=failed');
  await expect(popup(page).getByRole('alert')).toHaveText('登录没有成功，请再试一次');
});
