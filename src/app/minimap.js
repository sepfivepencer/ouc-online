// 小地图：北向上，显示角色位置和朝向。点击切换「附近 / 全校」。
import { el } from './ui.js';
import { drawPlan } from './planView.js';

export function createMinimap(parent) {
  const size = 180;
  const canvas = el('canvas', { class: 'minimap', width: size * 2, height: size * 2, title: '小地图（点击切换范围）' });
  parent.append(canvas);
  const ctx = canvas.getContext('2d');
  let base = null, map = null, zoomed = true, voxelSize = 1;

  canvas.addEventListener('click', () => { zoomed = !zoomed; });

  return {
    setCampus(campus, vs = 1) {
      voxelSize = vs;
      const b = campus.bounds;
      const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
      const scale = Math.min(1, 2048 / Math.max(w, h)); // 底图每米像素数
      base = document.createElement('canvas');
      map = drawPlan(base, campus, { width: Math.round(w * scale), height: Math.round(h * scale), padding: 0 });
      map.bounds = b;
    },
    /** pos：世界方块坐标；yaw：角色朝向（0 = 南） */
    update(pos, yaw) {
      if (!base) return;
      const S = canvas.width;
      ctx.fillStyle = '#c8d6a8';
      ctx.fillRect(0, 0, S, S);
      const mx = pos.x * voxelSize, mz = pos.z * voxelSize;
      const [px, pz] = map.toCanvas(mx, mz);
      let sx, sy, sw, sh, ax, ay;
      if (zoomed) {
        const r = 150 * map.scale; // 半径 150 米
        sx = px - r; sy = pz - r; sw = sh = r * 2;
        ctx.drawImage(base, sx, sy, sw, sh, 0, 0, S, S);
        ax = S / 2; ay = S / 2;
      } else {
        const k = Math.min(S / base.width, S / base.height);
        const ox = (S - base.width * k) / 2, oy = (S - base.height * k) / 2;
        ctx.drawImage(base, ox, oy, base.width * k, base.height * k);
        ax = ox + px * k; ay = oy + pz * k;
      }
      // 朝向箭头：yaw=0 朝南（屏幕下方）
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(-yaw + Math.PI);
      ctx.beginPath();
      ctx.moveTo(0, -14); ctx.lineTo(9, 10); ctx.lineTo(0, 5); ctx.lineTo(-9, 10); ctx.closePath();
      ctx.fillStyle = '#e8432e'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('N', S / 2 - 7, 22);
    },
    dispose() { canvas.remove(); }
  };
}
