// 把几个字变成夜空里的一片火星：先用系统字体画在小画布上，再把有笔画的格子取出来。

/** 每个字在夜空里多宽（米）；字多时整体缩到 MAX_WIDTH 以内 */
const CHAR = 50;
export const MAX_WIDTH = 210;
/** 每个字画多大（像素）、隔几像素取一个点。笔画多的字也要认得出，所以不能太稀 */
const CELL = 128,
  STEP = 4;

/** 这几个字在夜空里有多宽（米） */
export const wordWidth = (text) => Math.min(MAX_WIDTH, [...text].length * CHAR);

/** @param {string} text @returns {Array<[number, number, number]>} 相对于中心的位置（米） */
export function textDots(text) {
  const chars = [...text],
    canvas = document.createElement('canvas');
  canvas.width = chars.length * CELL;
  canvas.height = CELL;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = `900 ${CELL * 0.86}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  chars.forEach((c, i) => ctx.fillText(c, (i + 0.5) * CELL, CELL * 0.53));
  const { data } = ctx.getImageData(0, 0, canvas.width, CELL),
    scale = wordWidth(text) / canvas.width,
    dots = [];
  for (let y = STEP / 2; y < CELL; y += STEP)
    for (let x = STEP / 2; x < canvas.width; x += STEP)
      if (data[(y * canvas.width + x) * 4 + 3] > 128)
        dots.push([(x - canvas.width / 2) * scale, (CELL / 2 - y) * scale, 0]);
  return dots;
}
