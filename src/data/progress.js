// 进度上报的小工具。约定：onProgress(text, fraction)，fraction 是 0~1，省略表示这一步没法估算（界面显示不确定进度）。

/**
 * 把子步骤 0~1 的进度映射到父进度的 [from, to] 区间。
 * @param {((text:string, fraction?:number)=>void)|undefined} onProgress
 * @param {number} from
 * @param {number} to
 * @returns {(text:string, fraction?:number)=>void}
 */
export function scaleProgress(onProgress, from, to) {
  if (!onProgress) return () => {};
  return (text, fraction) => onProgress(text, fraction == null ? undefined : from + (to - from) * clamp01(fraction));
}

/**
 * 总大小未知的下载：随已下载字节数逐渐接近 1，但永远不到 1（下载完成后由调用方报 1）。
 * @param {number} bytes
 * @param {number} [typical] 典型大小，下载到这么多时约为 63%
 */
export function downloadFraction(bytes, typical = 2_000_000) {
  return 1 - Math.exp(-Math.max(0, bytes) / typical);
}

/** 人类可读的字节数 */
export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 用户取消时抛出的错误 */
export function abortError() {
  return new DOMException('已取消', 'AbortError');
}

/** 等 promise，但用户一取消就立刻抛出取消原因。用于自己没法中断的步骤，例如 import() */
export function orAbort(promise, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    promise.then(resolve, reject);
  });
}

export const isAbortError = (err) => err?.name === 'AbortError';

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}
