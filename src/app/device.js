// 设备判断：是不是触屏操作。样式用 html.touch 区分，脚本用 isTouch()。
const root = typeof document === 'undefined' ? null : document.documentElement;
const coarse = () => Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);

/** 当前按触屏方式操作 */
export const isTouch = () => Boolean(root?.classList.contains('touch'));

/** 主要输入就是手指（手机、平板），用来选画质；带触屏的电脑不算 */
export const isMobile = coarse;

/** 启动时调用一次。带触屏的电脑第一次用手指点的时候再切过去 */
export function watchTouch() {
  if (coarse()) {
    root.classList.add('touch');
    return;
  }
  const onDown = (e) => {
    if (e.pointerType !== 'touch') return;
    root.classList.add('touch');
    window.removeEventListener('pointerdown', onDown, true);
  };
  window.addEventListener('pointerdown', onDown, true);
}
