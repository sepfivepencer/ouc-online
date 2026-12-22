import { describe, expect, it } from 'vitest';
import { QUIET_MS, shouldOffer } from '../src/app/loginPopup.js';

describe('首页要不要主动弹出登录框', () => {
  const now = 1_800_000_000_000;
  const offer = (status, closedAt = NaN) => shouldOffer({ status, closedAt, now });

  it('没登录、没叉掉过就弹', () => {
    expect(offer('out')).toBe(true);
  });

  it('已登录、正在连接、连不上、没有账号服务时都不弹', () => {
    for (const status of ['in', 'loading', 'offline', 'off']) expect(offer(status), status).toBe(false);
  });

  it('叉掉后 7 天内不弹，过了再弹', () => {
    expect(offer('out', now - 1000)).toBe(false);
    expect(offer('out', now - QUIET_MS + 1000)).toBe(false);
    expect(offer('out', now - QUIET_MS)).toBe(true);
  });

  it('设备时间往回调过，也不会永远不弹', () => {
    expect(offer('out', now + 365 * 24 * 3600 * 1000)).toBe(true);
  });
});
