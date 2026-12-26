// 测试用的机器没有显卡，用 CPU 画一帧校园要一两秒，慢的机器要近十秒。页面画完一帧马上画下一帧的话，
// Playwright 的每个小步骤都要排队等一帧，点一次按钮要等十几帧，就会超时。
// 所以每画完一帧，歇的时间和画的一样长，让测试的操作插进来。用法：page.addInitScript(restBetweenFrames)。
export const restBetweenFrames = () => {
  const nextFrame = window.requestAnimationFrame.bind(window);
  let waiting = new Map(),
    lastId = 0,
    rest = 500;
  // 和浏览器一样，同一帧里登记的都按先后一起执行
  const run = () => {
    const start = performance.now(),
      now = waiting;
    waiting = new Map();
    for (const draw of now.values()) draw(start);
    // 这里只是把活交出去了，画面还没画完。下下帧轮到时才算画完
    nextFrame(() =>
      nextFrame(() => {
        rest = Math.max(500, performance.now() - start);
        busy = false;
        schedule();
      }),
    );
  };
  let busy = false;
  const schedule = () => {
    if (busy || !waiting.size) return;
    busy = true;
    setTimeout(() => nextFrame(run), rest);
  };
  window.requestAnimationFrame = (draw) => {
    waiting.set(++lastId, draw);
    schedule();
    return lastId;
  };
  window.cancelAnimationFrame = (id) => waiting.delete(id);
};
