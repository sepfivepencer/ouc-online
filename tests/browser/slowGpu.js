// 测试用的机器没有显卡，用 CPU 画一帧校园要一两秒。页面画完一帧马上画下一帧的话，
// Playwright 的每个小步骤都要排队等一帧，点一次按钮要等十几帧，慢的机器上就会超时。
// 每画完一帧歇半秒，测试的操作就能插进来。用法：page.addInitScript(restBetweenFrames)。
export const restBetweenFrames = () => {
  const nextFrame = window.requestAnimationFrame.bind(window);
  let waiting = new Map(),
    lastId = 0;
  // 和浏览器一样，同一帧里登记的都按先后一起执行
  const run = () => {
    const now = waiting;
    waiting = new Map();
    for (const draw of now.values()) draw(performance.now());
  };
  window.requestAnimationFrame = (draw) => {
    if (!waiting.size) setTimeout(() => nextFrame(run), 500);
    waiting.set(++lastId, draw);
    return lastId;
  };
  window.cancelAnimationFrame = (id) => waiting.delete(id);
};
