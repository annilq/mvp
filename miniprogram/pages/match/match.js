const api = require('../../utils/api');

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

  onStart() { this.setData({ phase: 'scoring' }); },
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
  }
});
