import { expect, test } from '@playwright/test';
import { restBetweenFrames } from './slowGpu.js';

test('填写一场烟花演出，试放，再回来接着填', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route(
    (url) => url.origin !== baseURL,
    (route) => route.abort(),
  );
  await page.routeWebSocket(/\/rooms\//, () => {}); // 聊天室也不要连到真的服务器
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.addInitScript(restBetweenFrames);
  await page.goto('/?lab=fireworks');
  const editor = page.getByRole('dialog', { name: '烟花演出' });
  await editor.getByLabel('夜空里的字，第 1 组').fill('新年快乐');
  await editor.getByLabel('字幕').fill('第一句\n\n第二句');
  await editor.getByRole('button', { name: '复制链接' }).click();
  await expect(page.locator('#toast')).toHaveText('先填开场时间');
  await editor.getByLabel('开场时间').fill('2030-01-01T20:00');
  await editor.getByRole('button', { name: '复制链接' }).click();
  const link = await editor.getByLabel('演出链接').inputValue();
  expect(link).toMatch(/\/\?lab=fireworks#[\w-]{40,}$/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await editor.getByRole('button', { name: '试放一遍' }).click();
  await expect(page.locator('.show-card')).toContainText('点入场后', { timeout: 120_000 });
  await page.getByRole('button', { name: '入场' }).click();
  await expect(page.locator('.show-card')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/in-show/, { timeout: 30_000 });
  await expect(page.locator('.tour-hud')).toBeHidden();
  await page.getByRole('button', { name: '自由走动' }).click();
  await expect(page.locator('.tour-hud')).toBeVisible();

  // 回到首页接着填；关掉以后就是普通首页
  await page.locator('#btn-home').click();
  await expect(editor.getByLabel('夜空里的字，第 1 组')).toHaveValue('新年快乐');
  await editor.getByRole('button', { name: '关闭' }).click();
  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(page.locator('.show-layer')).toHaveCount(0);
  expect(errors, '页面报错').toEqual([]);
});
