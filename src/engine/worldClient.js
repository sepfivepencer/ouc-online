// 主线程这一侧：启动 Worker 生成世界，逐片接收方块数据和远景网格。
// 内联进主脚本：单独的 Worker 文件在网站更新后会被删掉，更新前打开的页面就启动不了它。
import WorldWorker from './worldWorker.js?worker&inline';
import { World } from './world.js';
import { abortError } from '../data/progress.js';

let seq = 0;

/**
 * @param {{campus:object, landmarks:Array<{entry:object, buffer:ArrayBuffer}>, config?:object, surroundings?:object, district?:object, trees?:object, style?:'voxel'|'smooth',
 *          onRegion:(msg:object)=>void, onProgress?:(text:string, fraction?:number)=>void}} opts
 *   onProgress 的 fraction 是 0~1（体素化约占 60%，网格 40%）；细腻画风不回调 onRegion
 * @returns {{promise: Promise<object>, cancel: () => void}} cancel 会结束 Worker，promise 以 AbortError 拒绝
 */
export function generateWorld({
  campus,
  landmarks,
  config,
  surroundings,
  district,
  trees,
  style,
  onRegion,
  onProgress,
}) {
  const worker = new WorldWorker();
  const id = ++seq;
  const world = new World(config?.chunkSize ?? 32);
  let rejectJob = null;
  const promise = new Promise((resolve, reject) => {
    rejectJob = reject;
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress?.(m.message, m.fraction);
      else if (m.type === 'region') {
        for (const s of m.chunks) {
          const c = world.chunkAt(s.cx, s.cz, true);
          c.height = s.height;
          c.data = s.data;
        }
        if (m.far) onRegion(m);
      } else if (m.type === 'done') {
        worker.terminate();
        resolve({ ...m, world });
      } else if (m.type === 'error') {
        worker.terminate();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(
        new Error(e.message || '浏览器没能启动生成校园的后台程序，请刷新页面，或换新版 Chrome、Edge、Safari 再试'),
      );
    };
  });
  // landmarks 的 ArrayBuffer 复制给 Worker（保留主线程一份以便重新生成）
  worker.postMessage({ type: 'build', id, campus, landmarks, config, surroundings, district, trees, style });
  return {
    promise,
    cancel: () => {
      worker.terminate();
      rejectJob(abortError());
    },
  };
}
