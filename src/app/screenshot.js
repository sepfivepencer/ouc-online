// 截图：保存当前画面为 PNG，右下角加上 OSM 版权标注。
export function takeScreenshot(view, campusName) {
  view.post.render(view.env.night); // 确保缓冲区是最新一帧
  const src = view.renderer.domElement;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  const s = Math.max(1, src.width / 1400);
  const text = `${campusName} · gtaschool.tech · 地图数据 © OpenStreetMap contributors`;
  g.font = `${Math.round(13 * s)}px -apple-system, "PingFang SC", sans-serif`;
  const w = g.measureText(text).width + 16 * s;
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillRect(c.width - w, c.height - 26 * s, w, 26 * s);
  g.fillStyle = '#fff';
  g.fillText(text, c.width - w + 8 * s, c.height - 8 * s);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const t = new Date();
    a.download = `${campusName}-${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}
