// 加载进度层：按初始化步骤推进，同时统计 Three.js 加载器（贴图、模型）的进度。
import * as THREE from 'three';

// 让出一帧给浏览器刷新进度条；后台标签页不触发 rAF，用定时器兜底，保证初始化照常进行
const nextFrame = () => new Promise((resolve) => {
  requestAnimationFrame(() => resolve());
  setTimeout(resolve, 50);
});

export function createLoadingOverlay(totalSteps) {
  const overlay = document.getElementById('loading-overlay');
  const bar = document.getElementById('loading-bar');
  const text = document.getElementById('loading-text');
  let stepsDone = 0;
  let assetsLoaded = 0;
  let assetsTotal = 0;

  function render() {
    // 初始化步骤占 70%，贴图/模型等异步资源占 30%（没有资源时这部分直接算满）
    const assetRatio = assetsTotal ? assetsLoaded / assetsTotal : 1;
    const pct = Math.round(8 + (stepsDone / totalSteps) * 62 + assetRatio * 30 * (stepsDone / totalSteps));
    bar.style.width = `${Math.min(pct, 100)}%`;
    overlay.setAttribute('aria-valuenow', String(Math.min(pct, 100)));
  }

  THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => {
    assetsLoaded = loaded;
    assetsTotal = total;
    render();
  };

  render();

  return {
    /** 执行一个初始化步骤，并在前后各让出一帧，让进度条能刷新 */
    async step(label, fn) {
      text.textContent = label;
      await nextFrame();
      const result = await fn();
      stepsDone += 1;
      render();
      return result;
    },
    async finish() {
      text.textContent = '准备就绪';
      bar.style.width = '100%';
      await nextFrame();
      overlay.classList.add('done');
      setTimeout(() => overlay.remove(), 700);
    }
  };
}
