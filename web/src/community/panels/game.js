// 小游戏「赶海拾贝」：30 秒点贝壳，带排行榜。
import { $, esc, api, state, toast, avatar, openPanel, isPanelOpen } from '../core.js';

export async function game() {
  const { top } = await api('/api/scores');
  openPanel('🐚 赶海拾贝', `
    <p class="muted">退潮啦！30 秒内尽可能多地捡起沙滩上的贝壳。🐚 +1，🦀 +3，⭐ +5，小心 🪼 水母 −3。</p>
    <div class="row spread" style="margin:8px 0"><b>得分：<span id="score">0</span></b><b>⏱ <span id="time">30</span>s</b><button class="btn primary" id="start">开始</button></div>
    <div class="game-area" id="area"></div>
    <h3>🏆 排行榜</h3>
    <table class="rank">${top.map((r, i) => `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${avatar(r.nickname, r.color)} ${esc(r.nickname)}</td><td style="text-align:right"><b>${r.score}</b></td></tr>`).join('') || '<tr><td class="muted">还没有成绩，来当第一名！</td></tr>'}</table>
  `);
  const area = $('#area');
  let score = 0, timer, spawner, left;
  const items = [['🐚', 1, 60], ['🦀', 3, 20], ['⭐', 5, 8], ['🪼', -3, 12]];
  const pick = () => { let r = Math.random() * 100; for (const it of items) { if ((r -= it[2]) < 0) return it; } return items[0]; };
  const stop = () => { clearInterval(timer); clearInterval(spawner); };
  $('#start').onclick = () => {
    score = 0; left = 30; $('#score').textContent = 0; $('#time').textContent = 30; area.innerHTML = '';
    $('#start').disabled = true;
    stop();
    spawner = setInterval(() => {
      if (!area.isConnected || !isPanelOpen()) return stop(); // 面板关掉或切走就停
      const [ch, pts] = pick();
      const el = document.createElement('span');
      el.className = 'shell'; el.textContent = ch;
      el.style.left = (5 + Math.random() * 85) + '%'; el.style.top = (52 + Math.random() * 38) + '%';
      el.onclick = () => { score = Math.max(0, score + pts); $('#score').textContent = score; el.remove(); };
      area.appendChild(el);
      setTimeout(() => el.remove(), 1400 + Math.random() * 600);
    }, 450);
    timer = setInterval(async () => {
      if (!area.isConnected) return stop();
      $('#time').textContent = --left;
      if (left <= 0) {
        stop(); area.innerHTML = `<div class="empty" style="padding-top:120px"><b>本局得分 ${score}</b></div>`;
        $('#start').disabled = false; $('#start').textContent = '再来一局';
        if (state.user) { await api('/api/scores', { method: 'POST', body: { game: 'shell', score } }).catch(() => {}); toast('成绩已记录'); }
        else toast('登录后成绩才会进入排行榜');
      }
    }, 1000);
  };
}
