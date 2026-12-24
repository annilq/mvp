const T = require('./tokens');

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

function courtLines(ctx, W, H) {
  ctx.save();
  ctx.globalAlpha = .35;
  ctx.strokeStyle = T.court;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, W - 40, H - 40);
  ctx.beginPath();
  ctx.moveTo(20, H / 2);
  ctx.lineTo(W - 20, H / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 76, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(W / 2 - 110, 20, 220, 110);
  ctx.strokeRect(W / 2 - 110, H - 130, 220, 110);
  ctx.restore();
}

function render(canvas, match, playerMap) {
  const W = 750;
  const a = rows(match, match.a, playerMap);
  const b = rows(match, match.b, playerMap);
  const maxRows = Math.max(a.length, b.length, 1);
  const H = 620 + maxRows * 56;

  const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 2;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  ctx.fillStyle = T.courtFloor;
  ctx.fillRect(0, 0, W, H);
  courtLines(ctx, W, H);

  // 白板纸面
  ctx.fillStyle = T.paper;
  ctx.fillRect(34, 34, W - 68, H - 68);
  ctx.fillStyle = T.board;
  ctx.fillRect(30, 38, W - 60, H - 72);
  ctx.fillStyle = T.paper;
  ctx.fillRect(34, 34, W - 68, H - 68);

  ctx.fillStyle = T.ink2;
  ctx.font = '24px sans-serif';
  ctx.fillText(T.brand + ' · 比赛结果', 60, 84);
  const d = new Date((match.endedAt && (match.endedAt.$date || match.endedAt)) || match.createdAt.$date || match.createdAt);
  ctx.textAlign = 'right';
  ctx.fillText(d.toLocaleDateString('zh-CN'), W - 60, 84);
  ctx.textAlign = 'left';

  // 记号笔标题与下划线
  ctx.fillStyle = T.ink;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(match.a + ' 队 vs ' + match.b + ' 队', 60, 146);
  ctx.fillStyle = T.marker;
  ctx.fillRect(60, 156, 260, 6);

  const sa = sum(match, match.a), sb = sum(match, match.b);
  ctx.textAlign = 'center';
  ctx.fillStyle = T.markerInk;
  ctx.font = 'bold 104px sans-serif';
  ctx.fillText(String(sa), W * 0.28, 285);
  ctx.fillStyle = T.teamB;
  ctx.fillText(String(sb), W * 0.72, 285);
  ctx.fillStyle = T.ink2;
  ctx.font = 'bold 56px sans-serif';
  ctx.fillText(':', W * 0.5, 270);

  // 倾斜的橙色下划线
  ctx.save();
  ctx.translate(W / 2, 312);
  ctx.rotate(-0.01);
  ctx.fillStyle = T.marker;
  ctx.fillRect(-250, 0, 500, 6);
  ctx.restore();

  // 胜方盖章
  ctx.fillStyle = match.winner ? T.selected : T.board;
  ctx.fillRect(W / 2 - 170, 338, 340, 56);
  ctx.fillStyle = match.winner ? T.selectedInk : T.ink;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(match.winner ? match.winner + ' 队胜' : '比赛进行中', W / 2, 377);

  ctx.strokeStyle = T.line;
  ctx.beginPath();
  ctx.moveTo(60, 425);
  ctx.lineTo(W - 60, 425);
  ctx.stroke();

  function drawColumn(list, team, x) {
    ctx.textAlign = 'left';
    ctx.fillStyle = team === match.a ? T.markerInk : T.teamB;
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(team + ' 队阵容', x, 475);

    list.forEach((p, i) => {
      const y = 525 + i * 56;
      ctx.fillStyle = T.ink;
      ctx.font = '24px sans-serif';
      ctx.fillText(p.name.slice(0, 8), x, y);
      ctx.textAlign = 'right';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(p.points + '分', x + 250, y);
      ctx.font = '22px sans-serif';
      ctx.fillStyle = T.ink2;
      ctx.fillText(p.fouls + '犯', x + 315, y);
      ctx.textAlign = 'left';
    });
  }

  drawColumn(a, match.a, 60);
  drawColumn(b, match.b, 395);

  ctx.fillStyle = T.ink2;
  ctx.font = '22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(T.brand + ' · 每周一起打球', W * 0.5, H - 48);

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
