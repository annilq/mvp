const api = require('../../utils/api');
const poster = require('../../utils/poster');
const realtime = require('../../utils/realtime');

function nameOf(id, playerMap) { return api.label(id, playerMap); }

Page({
  data: {
    matchId: '', match: null, playerMap: {}, isCreator: false,
    phase: 'roster', sheetOpen: false, scoreTarget: null, loading: true,
    rowsView: [], extraView: [], totalA: 0, totalB: 0, aCount: 0, bCount: 0, winnerText: '', error: '',
    bumpId: '', lastAction: null, undoText: '', gone: false
  },

  onLoad(options) {
    this.setData({ matchId: options.id, isCreator: options.creator === '1' });
    this._shownOnce = false;
    this.refresh({ candidates: true });
  },

  onShow() {
    if (this.data.matchId && !this.data.gone) {
      if (this._shownOnce) this.refresh({ candidates: this.data.phase === 'roster' });
      this._shownOnce = true;
      this.startSync();
    }
  },

  onHide() { this.stopSync(); },
  onUnload() { this.stopSync(); },

  onPullDownRefresh() {
    this.refresh({ candidates: true })
      .then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRefresh() { if (this.data.gone) return; realtime.markActivity(this); this.refresh(); },
  onBackHome() { wx.switchTab({ url: '/pages/index/index' }); },
  onRetry() { if (this.data.gone) return; this.setData({ error: '' }, () => this.refresh()); },

  startSync() {
    if (!this.data.matchId || this.data.gone) return;
    realtime.start(this, () => this.refresh(), { immediate: false });
  },

  stopSync() { realtime.stop(this); },

  refresh(opts) {
    const wantCandidates = !!(opts && opts.candidates);
    return api.call('getMatch', {
      matchId: this.data.matchId,
      includeCandidates: wantCandidates
    }).then(r => {
      const m = r.match, pm = r.playerMap || {};
      if (wantCandidates || !this._candidates) this._candidates = r.allPlayers || [];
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
      const phase = m.ended ? 'ended' : (m.startedAt || this.data.phase === 'scoring' ? 'scoring' : 'roster');
      const extraView = this._candidates.filter(p => !m.parts[p._id]).map(p => ({
        id: p._id, name: nameOf(p._id, pm), teams: [m.a, m.b]
      }));
      const payload = {
        match: m, playerMap: pm, isCreator, rowsView, extraView, totalA, totalB,
        aCount: counts[m.a] || 0, bCount: counts[m.b] || 0,
        phase, winnerText: m.ended ? m.winner + ' 队胜' : '', error: '', loading: false
      };
      const sig = JSON.stringify(payload);
      if (sig !== this._lastSig) { this._lastSig = sig; this.setData(payload); }
      else if (this.data.error) this.setData({ error: '' });
      if (this.data.sheetOpen && this.data.scoreTarget) {
        const fresh = rowsView.find(r => r.id === this.data.scoreTarget.id);
        if (fresh) this.setData({ scoreTarget: fresh });
      }
      if (m.ended && this.data.lastAction) this.setData({ lastAction: null, undoText: '' });
    }).catch(e => {
      if (e.code === 'NOT_FOUND') {
        realtime.stop(this);
        this.setData({ loading: false, gone: true, error: '该比赛已不存在或已被删除，请返回首页' });
        return;
      }
      this.setData({ loading: false, error: e.message });
    });
  },

  run(action, data, after) {
    realtime.markActivity(this);
    wx.showLoading({ title: '处理中' });
    return api.call(action, Object.assign({ matchId: this.data.matchId }, data || {}))
      .then(() => { wx.hideLoading(); if (after) after(); return this.refresh().then(() => true); })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); return false; });
  },

  onStart() {
    this.setData({ phase: 'scoring' });
    this.run('startMatch');
  },
  noop() {},
  onPlayerTap(e) {
    const row = this.data.rowsView.find(r => r.id === e.currentTarget.dataset.id);
    if (!row) return;
    this.setData({ scoreTarget: row, sheetOpen: true });
  },
  onCloseSheet() { this.setData({ sheetOpen: false, scoreTarget: null }); },
  onAdjust(e) {
    const target = this.data.scoreTarget;
    if (!target) return;
    if (!target.active) {
      wx.showToast({ title: '该球员已退出本场，请先归队', icon: 'none' });
      return;
    }
    const id = target.id;
    const mode = e.currentTarget.dataset.mode;
    const value = Number(e.currentTarget.dataset.value) || 1;
    const verb = mode === 'add' ? ('加 ' + value + ' 分')
      : mode === 'sub' ? ('减 ' + value + ' 分')
      : mode === 'foul+' ? '加 1 次犯规' : '减 1 次犯规';
    const inverse = { add: 'sub', sub: 'add', 'foul+': 'foul-', 'foul-': 'foul+' }[mode];
    const next = Object.assign({}, target);
    if (mode === 'add') next.points += value;
    else if (mode === 'sub') next.points = Math.max(0, next.points - value);
    else if (mode === 'foul+') next.fouls += 1;
    else next.fouls = Math.max(0, next.fouls - 1);
    this.setData({
      lastAction: { playerId: id, mode: inverse, value },
      undoText: '撤销：' + target.name + ' ' + verb,
      sheetOpen: true,
      scoreTarget: next
    });
    setTimeout(() => this.setData({ bumpId: id }), 0);
    setTimeout(() => this.setData({ bumpId: '' }), 240);
    this.run('matchAdjust', { playerId: id, mode, value }).then(ok => {
      if (!ok) this.setData({ lastAction: null, undoText: '', scoreTarget: target });
    });
  },
  onUndo() {
    const a = this.data.lastAction;
    if (!a) return;
    this.setData({ lastAction: null, undoText: '' });
    this.run('matchAdjust', { playerId: a.playerId, mode: a.mode, value: a.value });
  },
  onToggle(e) { this.run('matchToggle', { playerId: e.currentTarget.dataset.id }); },
  onJoin(e) {
    const d = e.currentTarget.dataset;
    this.run('matchJoin', { playerId: d.id, team: d.team });
  },
  onEnd() {
    wx.showModal({
      title: '结束比赛',
      content: '结束后名单与分数定格，胜负不可修改。确认结束？',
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
