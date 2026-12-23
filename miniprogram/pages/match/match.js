const api = require('../../utils/api');
const poster = require('../../utils/poster');

function nameOf(id, playerMap) { return api.label(id, playerMap); }

Page({
  data: {
    matchId: '', match: null, playerMap: {}, isCreator: false,
    phase: 'roster', mode: 'add', value: 1,
    rowsView: [], extraView: [], totalA: 0, totalB: 0, aCount: 0, bCount: 0, winnerText: '', error: ''
  },

  onLoad(options) {
    this.setData({ matchId: options.id, isCreator: options.creator === '1' });
    this.refresh();
  },

  onShow() {
    if (this.data.matchId) {
      this.stopPoll();
      this.pollTimer = setInterval(() => this.refresh(), 3000);
    }
  },

  onHide() { this.stopPoll(); },
  onUnload() { this.stopPoll(); },

  stopPoll() {
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
  },

  refresh() {
    return api.call('getMatch', { matchId: this.data.matchId }).then(r => {
      const m = r.match, pm = r.playerMap || {};
      const isCreator = this.data.isCreator;
      const sums = {}, counts = {};
      const rowsView = Object.keys(m.parts).map(id => {
        const p = m.parts[id];
        sums[p.team] = (sums[p.team] || 0) + p.points;
        counts[p.team] = (counts[p.team] || 0) + 1;
        return {
          id, name: nameOf(id, pm), team: p.team, points: p.points,
          fouls: p.fouls, active: p.active, inA: p.team === m.a
        };
      });
      const totalA = sums[m.a] || 0, totalB = sums[m.b] || 0;
      const phase = m.ended ? 'ended' : (this.data.phase === 'scoring' ? 'scoring' : 'roster');
      const extraView = (r.allPlayers || []).filter(p => !m.parts[p._id]).map(p => ({
        id: p._id, name: nameOf(p._id, pm), teams: [m.a, m.b]
      }));
      this.setData({
        match: m, playerMap: pm, isCreator, rowsView, extraView, totalA, totalB,
        aCount: counts[m.a] || 0, bCount: counts[m.b] || 0,
        phase, winnerText: m.ended ? m.winner + ' 队胜' : '', error: ''
      });
    }).catch(e => this.setData({ error: e.message }));
  },

  run(action, data, after) {
    wx.showLoading({ title: '处理中' });
    return api.call(action, Object.assign({ matchId: this.data.matchId }, data || {}))
      .then(() => { wx.hideLoading(); if (after) after(); return this.refresh(); })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onStart() {
    this.setData({ phase: 'scoring' });
    this.run('startMatch');
  },
  onMode(e) { this.setData({ mode: e.currentTarget.dataset.mode }); },
  onValue(e) { this.setData({ value: Number(e.currentTarget.dataset.value) }); },
  onScore(e) { this.run('matchAdjust', { playerId: e.currentTarget.dataset.id, mode: this.data.mode, value: this.data.value }); },
  onToggle(e) { this.run('matchToggle', { playerId: e.currentTarget.dataset.id }); },
  onJoin(e) {
    const d = e.currentTarget.dataset;
    this.run('matchJoin', { playerId: d.id, team: d.team });
  },
  onEnd() {
    wx.showModal({
      title: '结束比赛',
      content: '结束后名单定格并显示胜负，分数仍可改。确认结束？',
      success: res => { if (res.confirm) this.run('endMatch'); }
    });
  },

  onShareResult() {
    wx.showLoading({ title: '生成中' });
    wx.createSelectorQuery().in(this).select('#poster').fields({ node: true, size: true }).exec(res => {
      const node = res && res[0] && res[0].node;
      if (!node) { wx.hideLoading(); wx.showToast({ title: '画布未就绪', icon: 'none' }); return; }
      poster.render(node, this.data.match, this.data.playerMap)
        .then(path => {
          wx.hideLoading();
          if (wx.showShareImageMenu) {
            wx.showShareImageMenu({
              path,
              fail: () => {
                wx.previewImage({ urls: [path] });
                wx.showToast({ title: '可长按图片保存后发群', icon: 'none', duration: 2500 });
              }
            });
          } else if (wx.shareImageMessage) {
            wx.shareImageMessage({
              imagePath: path,
              fail: () => wx.previewImage({ urls: [path] })
            });
          } else {
            wx.previewImage({ urls: [path] });
          }
        })
        .catch(() => {
          wx.hideLoading();
          wx.showToast({ title: '生成图片失败', icon: 'none' });
        });
    });
  }
});
