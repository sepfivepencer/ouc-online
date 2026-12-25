// 对时：几台设备要在同一秒看到同一朵烟花，但各人电脑、手机的时钟可能差几秒到几分钟，所以都以网站服务器的时间为准。
// 网站的每次回应都带着服务器时间（Date），只精确到秒。连问十几次，把每次能确定的范围取交集，就能准到零点几秒。

/** 问几次、隔多久问一次（毫秒）：加起来跨过一秒多，一定能碰上一次「跳秒」 */
const TIMES = 12,
  GAP = 95;

/**
 * 每个样本说明：服务器在 sent 到 got 之间的某一刻，时间在 date 到 date+1000 之间。
 * @param {Array<{sent:number, got:number, date:number}>} samples 毫秒；sent、got 是本机计时器的读数
 * @returns {{offset:number, error:number}|null} 服务器时间 = 本机读数 + offset，最多差 error
 */
export function narrow(samples) {
  let lo = -Infinity,
    hi = Infinity;
  for (const { sent, got, date } of samples) {
    const a = date - got,
      b = date + 1000 - sent;
    // 和前面的对不上：中间的缓存服务器时间不一致，以后来的为准
    if (a > hi || b < lo) {
      lo = a;
      hi = b;
    } else {
      lo = Math.max(lo, a);
      hi = Math.min(hi, b);
    }
  }
  return Number.isFinite(lo) ? { offset: (lo + hi) / 2, error: (hi - lo) / 2 } : null;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 用 performance.now() 计时而不是 Date.now()：中途有人调整设备时间也不受影响。
 * @param {{url?:string, fetchImpl?:typeof fetch, now?:()=>number, gap?:number}} [opts]
 */
export function createClock({
  url = globalThis.location?.pathname ?? '/',
  fetchImpl = (...args) => fetch(...args),
  now = () => performance.now(),
  gap = GAP,
} = {}) {
  let offset = Date.now() - now(), // 对时之前（或者对不上时）用设备自己的时间
    error = null;
  return {
    /** 现在的服务器时间（UTC 毫秒） */
    now: () => now() + offset,
    /** 最多差多少毫秒；null 表示没对上，用的是设备自己的时间 */
    get error() {
      return error;
    },
    /** @returns {Promise<boolean>} 对上了没有。断网时不会抛错 */
    async sync() {
      const one = async (i) => {
        await wait(i * gap);
        const sent = now();
        try {
          const res = await fetchImpl(url, { method: 'HEAD', cache: 'no-store' });
          const got = now(),
            date = Date.parse(res.headers.get('date') ?? '');
          return Number.isFinite(date) ? { sent, got, date } : null;
        } catch {
          return null;
        }
      };
      const samples = (await Promise.all(Array.from({ length: TIMES }, (_, i) => one(i)))).filter(Boolean);
      const found = narrow(samples.sort((a, b) => a.got - b.got));
      if (!found) return false;
      ({ offset, error } = found);
      return true;
    },
  };
}
