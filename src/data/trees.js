// data/schools/<id>/trees.json（scripts/trees.py 从树冠高度图里找出的真实树木）的解码。

/**
 * @param {{x0:number, z0:number, count:number, data:string}|null} raw
 * @returns {{count:number, x:Float32Array, z:Float32Array, height:Float32Array, crown:Float32Array}|null} 单位米；height 从地面到树顶，crown 是树冠半径
 */
export function decodeTrees(raw) {
  if (!raw) return null;
  const bytes = Uint8Array.from(atob(raw.data), (c) => c.charCodeAt(0)),
    view = new DataView(bytes.buffer),
    n = raw.count;
  const out = {
    count: n,
    x: new Float32Array(n),
    z: new Float32Array(n),
    height: new Float32Array(n),
    crown: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    out.x[i] = raw.x0 + view.getUint16(i * 6, true) / 10;
    out.z[i] = raw.z0 + view.getUint16(i * 6 + 2, true) / 10;
    out.height[i] = bytes[i * 6 + 4] / 5;
    out.crown[i] = bytes[i * 6 + 5] / 10;
  }
  return out;
}

/**
 * 真实的树高和冠幅换成画树用的尺寸：h 树干高，r 树冠参数（细腻画风的树冠半径是 r × 1.22）。
 * 卫星推算的树高偏差有两三米，树太矮配不上冠幅时稍微抬高一点，保住树荫面积。
 */
export function treeShape(height, crown, conifer) {
  if (conifer)
    return { h: Math.max(1.5, (height - 5.85) / 1.525), r: Math.max(1.2, Math.min(crown, height * 0.28) / 1.22) };
  const R = Math.max(1.2, Math.min(crown, height * 0.5));
  return { h: Math.max(2, height - 0.9 - 1.6 * R), r: R / 1.22 };
}
