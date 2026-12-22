import { expect, test } from '@playwright/test';

const said = (id, name, text) => ({ id, user: `u-${name}`, name, text, at: Date.now() });

/** 断开外部网络，用假的账号服务和聊天室 */
test('在校园里看到别人，看聊天室，登录、起昵称后发言、加好友、私聊', async ({ page, baseURL }) => {
  let user = null;
  const LAN = { id: 'u-小蓝', name: '小蓝' };
  let friendship = { friends: [], asks: [], asked: [] },
    inbox = null;
  await page.route(
    (url) => url.origin !== baseURL,
    (route) => {
      const { pathname } = new URL(route.request().url());
      const json = (body) =>
        route.fulfill({
          json: body,
          headers: {
            'Access-Control-Allow-Origin': baseURL,
            'Access-Control-Allow-Credentials': 'true',
            'Access-Control-Allow-Methods': 'PUT, POST',
            'Access-Control-Allow-Headers': 'Content-Type',
          },
        });
      if (pathname === '/auth/email/verify') user = { name: '同学 1234', nickname: null };
      if (pathname === '/me/nickname' && route.request().method() === 'PUT') {
        user.nickname = route.request().postDataJSON().nickname;
        return json({ nickname: user.nickname });
      }
      if (pathname === '/friends') return json(friendship);
      if (pathname === `/friends/${encodeURIComponent(LAN.id)}`) {
        friendship = { ...friendship, asked: [LAN] };
        return json({ status: 'asked' });
      }
      if (pathname.endsWith('/messages')) {
        if (route.request().method() === 'GET') return json({ messages: [] });
        return json({ message: { id: 1, user: 'me', text: route.request().postDataJSON().text, at: Date.now() } });
      }
      if (pathname === '/me') return json({ user, avatar: null, schools: [] });
      if (/^\/(auth|me)\//.test(pathname)) return json({ ok: true });
      return route.abort();
    },
  );
  /** 小蓝站在海大西海岸的出生点（data/landmarks/ouc-west/manifest.json） */
  const others = [{ key: 'k2', ...LAN, avatar: 'QAEAAIICHX', at: [357730803, 1200289014, 100, 277, 0] }];
  const rooms = [];
  const messages = [said(1, '小蓝', '<b>图书馆</b>有位置吗')];
  await page.routeWebSocket(/\/rooms\//, (ws) => {
    rooms.push(new URL(ws.url()).pathname);
    const me = user?.nickname ? { id: 'me', name: user.nickname, admin: false } : null;
    ws.onMessage((data) => {
      if (data === 'ping') return ws.send('pong');
      const { type, text } = JSON.parse(data);
      if (type !== 'say') return;
      const message = { ...said(messages.length + 1, me.name, text), user: 'me' };
      messages.push(message);
      ws.send(JSON.stringify({ type: 'said', message }));
    });
    ws.send(JSON.stringify({ type: 'hello', me, key: 'k1', online: [LAN], guests: 1, messages, others }));
  });
  await page.routeWebSocket(/\/inbox$/, (ws) => {
    inbox = ws;
    ws.send('{"type":"hello"}');
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/?s=ouc-west');
  test.skip(await page.locator('#account-section').evaluate((n) => n.classList.contains('hidden')), '没有配置账号服务');
  await expect(page.locator('.tour-hud')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#busy')).toBeHidden({ timeout: 30_000 });

  await expect(page.locator('.names .name')).toHaveText('小蓝');

  // 下面只测聊天，停下 3D 画面：没有显卡时 CPU 全用来画它，点一下要等好几秒
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });

  // 没登录也能看；消息里的标签当文字显示
  await page.locator('.chat-btn').click();
  const chat = page.getByRole('region', { name: '聊天', exact: true });
  await expect(chat).toContainText('在线 2 人');
  await expect(chat.locator('.chat-text')).toHaveText('<b>图书馆</b>有位置吗');
  expect(rooms).toEqual(['/rooms/r15505849']);

  await chat.getByRole('button', { name: '登录后发言' }).click();
  const popup = page.getByRole('dialog', { name: '登录' });
  await popup.getByRole('button', { name: '用邮箱登录' }).click();
  await popup.getByLabel('邮箱').fill('a@example.com');
  await page.keyboard.press('Enter');
  await popup.getByLabel('验证码').fill('123456');
  await page.keyboard.press('Enter');
  await expect(popup).toBeHidden();

  await chat.getByLabel('昵称').fill('小海');
  await page.keyboard.press('Enter');
  await chat.getByLabel('说点什么').fill('有，三楼');
  await page.keyboard.press('Enter');
  await expect(chat.locator('.mine .chat-text')).toHaveText('有，三楼');
  await expect(chat.getByLabel('说点什么')).toHaveValue('');

  // 加好友，对方答应后点名字弹出私聊窗口
  const theirs = chat.locator('.chat-list li', { hasText: '图书馆' });
  await theirs.hover();
  await theirs.getByRole('button', { name: '加好友' }).click();
  await expect(theirs).toContainText('已申请好友');
  friendship = { friends: [{ ...LAN, unread: 0 }], asks: [], asked: [] };
  inbox.send('{"type":"friends"}');
  await chat.getByRole('button', { name: '好友', exact: true }).click();
  await chat.getByRole('button', { name: '小蓝' }).click();
  const direct = page.getByRole('region', { name: '私聊' });
  await direct.getByRole('textbox').fill('三楼见');
  await page.keyboard.press('Enter');
  await expect(direct.locator('.mine .chat-text')).toHaveText('三楼见');
  const reply = { id: 2, user: LAN.id, text: '好', at: Date.now() };
  inbox.send(JSON.stringify({ type: 'direct', between: ['me', LAN.id], message: reply }));
  await expect(direct.locator('.chat-text').last()).toHaveText('好');
  await page.keyboard.press('Escape');
  await expect(direct).toBeHidden();
  await chat.getByRole('button', { name: '聊天室' }).click();
  await chat.getByLabel('说点什么').focus();

  // 收起后能接着走路，不会还在打字
  await page.keyboard.press('Escape');
  await expect(chat).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(errors, '页面报错').toEqual([]);
});
