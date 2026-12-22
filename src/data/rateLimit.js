// 简单的串行限速器：同一个服务的请求排队执行，两次请求之间至少间隔 minIntervalMs。
export function createRateLimiter(minIntervalMs) {
  let last = 0;
  let chain = Promise.resolve();
  return function schedule(task) {
    const run = chain.then(async () => {
      const wait = last + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await task();
      } finally {
        last = Date.now();
      }
    });
    chain = run.catch(() => {});
    return run;
  };
}
