// 主线程这一侧：启动 Worker 生成世界，逐个接收区块网格。
import { World } from './world.js';
import { abortError } from '../data/progress.js';

let seq = 0;

/**
 * @param {{campus:object, landmarks:Array<{entry:object, buffer:ArrayBuffer}>, config?:object, surroundings?:object,
 *          onChunk:(msg:object)=>void, onProgress?:(text:string, fraction?:number)=>void}} opts
 *   onProgress 的 fraction 是 0~1（体素化约占 30%，网格 70%）
 * @returns {{promise: Promise<object>, cancel: () => void}} cancel 会结束 Worker，promise 以 AbortError 拒绝
 */
export function generateWorld({ campus, landmarks, config, surroundings, onChunk, onProgress }) {
  const worker = new Worker(new URL('./worldWorker.js', import.meta.url), { type: 'module' });
  const id = ++seq;
  const world = new World(config?.chunkSize ?? 32);
  let rejectJob = null;
  const promise = new Promise((resolve, reject) => {
    rejectJob = reject;
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress?.(m.message, m.fraction);
      else if (m.type === 'chunk') {
        const c = world.chunkAt(m.cx, m.cz, true);
        c.height = m.height; c.data = m.data;
        onChunk(m);
      } else if (m.type === 'done') { worker.terminate(); resolve({ ...m, world }); }
      else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'Worker 出错')); };
  });
  // landmarks 的 ArrayBuffer 复制给 Worker（保留主线程一份以便重新生成）
  worker.postMessage({ type: 'build', id, campus, landmarks, config, surroundings });
  return {
    promise,
    cancel: () => { worker.terminate(); rejectJob(abortError()); }
  };
}
