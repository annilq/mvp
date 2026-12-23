function label(id, playerMap) {
  const p = playerMap && playerMap[id];
  return (p && p.nickName) ? p.nickName : '球员' + String(id || '').slice(-4);
}

function sum(m, team) {
  return Object.keys(m.parts).reduce((s, id) => m.parts[id].team === team ? s + m.parts[id].points : s, 0);
}

function rows(m, team, playerMap) {
  return Object.keys(m.parts)
    .filter(id => m.parts[id].team === team)
    .map(id => {
      const p = m.parts[id];
      return {
        name: label(id, playerMap) + (p.active ? '' : '(退)'),
        points: p.points,
        fouls: p.fouls
      };
    });
}

function render(canvas, match, playerMap) {
  const W = 750;
  const a = rows(match, match.a, playerMap);
  const b = rows(match, match.b, playerMap);
  const maxRows = Math.max(a.length, b.length, 1);
  const H = 560 + maxRows * 56;

  const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 2;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#1e293b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 0, W, 10);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '24px sans-serif';
  ctx.fillText('篮球约球 · 比赛结果', 40, 60);
  const d = new Date((match.endedAt && (match.endedAt.$date || match.endedAt)) || match.createdAt.$date || match.createdAt);
  ctx.textAlign = 'right';
  ctx.fillText(d.toLocaleDateString('zh-CN'), W - 40, 60);
  ctx.textAlign = 'left';

  const sa = sum(match, match.a), sb = sum(match, match.b);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(match.a + ' 队', W * 0.26, 150);
  ctx.fillText(match.b + ' 队', W * 0.74, 150);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 90px sans-serif';
  ctx.fillText(String(sa), W * 0.26, 250);
  ctx.fillText(String(sb), W * 0.74, 250);
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText(':', W * 0.5, 240);

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(match.winner + ' 队胜', W * 0.5, 310);

  ctx.fillStyle = '#334155';
  ctx.fillRect(40, 345, W - 80, 2);

  function drawColumn(list, team, x) {
    ctx.textAlign = 'left';
    ctx.fillStyle = team === match.a ? '#60a5fa' : '#fb923c';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(team + ' 队阵容', x, 395);

    list.forEach((p, i) => {
      const y = 445 + i * 56;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '24px sans-serif';
      ctx.fillText(p.name.slice(0, 8), x, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.points + '分', x + 250, y);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(p.fouls + '犯', x + 315, y);
      ctx.textAlign = 'left';
    });
  }

  drawColumn(a, match.a, 40);
  drawColumn(b, match.b, 395);

  ctx.fillStyle = '#64748b';
  ctx.font = '22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('篮球约球 · 每周一起打球', W * 0.5, H - 36);

  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas,
      x: 0, y: 0, width: W, height: H, destWidth: W * dpr, destHeight: H * dpr,
      success: r => resolve(r.tempFilePath),
      fail: reject
    });
  });
}

module.exports = { render };
