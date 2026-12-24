const api = require('../../utils/api');

Page({
  data: {
    mode: 'list', meId: '', players: [], targetId: '', target: null, isSelf: false,
    starSlots: [1, 2, 3, 4, 5],
    newTag: '', error: '', loading: true
  },

  onLoad(options) {
    if (options.id) {
      this.loadDetail(options.id);
    } else {
      this.loadList();
    }
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 1 });
    if (this.data.mode === 'detail' && this.data.targetId) this.loadDetail(this.data.targetId);
    else if (this.data.players.length) this.loadList();
  },

  onPullDownRefresh() {
    const p = this.data.mode === 'detail' ? this.loadDetail(this.data.targetId) : this.loadList();
    p.then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRetry() {
    this.setData({ error: '', loading: true }, () => {
      if (this.data.mode === 'detail' && this.data.targetId) this.loadDetail(this.data.targetId);
      else if (this.data.mode === 'detail') this.loadList();
      else this.loadList();
    });
  },

  loadList() {
    return api.call('listPlayers').then(r => {
      const items = (r.players || []).map(p => Object.assign({}, p, {
        tagsView: (p.tags || []).map(t => t.count > 0 ? t.text + '+' + t.count : t.text)
      }));
      this.setData({ mode: 'list', players: items, meId: r.meId, error: '', loading: false });
      return api.resolveAvatars(items.map(p => p.avatarUrl)).then(map => {
        const updates = {};
        items.forEach((p, idx) => {
          const url = map[p.avatarUrl];
          if (url && url !== p.avatarUrl) updates['players[' + idx + '].avatarUrl'] = url;
        });
        if (Object.keys(updates).length) this.setData(updates);
      });
    }).catch(e => this.setData({ loading: false, error: e.message }));
  },

  loadDetail(id) {
    this.setData({ mode: 'detail', targetId: id });
    const ensureMe = this.data.meId || (getApp().globalData && getApp().globalData.playerId)
      ? Promise.resolve(this.data.meId || getApp().globalData.playerId)
      : wx.cloud.callFunction({ name: 'login' }).then(res => {
        const me = (res.result && res.result.player && res.result.player._id) || '';
        getApp().globalData.playerId = me;
        this.setData({ meId: me });
        return me;
      });
    return Promise.all([ensureMe, api.call('getPlayerProfile', { playerId: id })]).then(([me, r]) => {
      this.setData({ mode: 'detail', targetId: id, target: r.player, isSelf: !!me && id === me, error: '', loading: false });
      return api.resolveAvatar(r.player.avatarUrl).then(url => {
        if (this.data.targetId === id) this.setData({ 'target.avatarUrl': url });
      });
    }).catch(e => this.setData({ mode: 'detail', target: null, loading: false, error: e.message }));
  },

  onBack() { this.loadList(); },
  onOpenPlayer(e) { this.loadDetail(e.currentTarget.dataset.id); },

  submitScore(score) {
    if (this.data.isSelf) return;
    api.call('ratePlayer', { playerId: this.data.targetId, score })
      .then(r => this.setData({ 'target': Object.assign({}, this.data.target, r.profile) }))
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  },

  onStep(e) {
    const delta = Number(e.currentTarget.dataset.delta);
    const cur = Number(this.data.target && this.data.target.myScore) || 0;
    if (delta < 0 && cur === 0) return;
    const score = Math.min(5, Math.max(1, Math.round((cur + delta) * 2) / 2));
    this.submitScore(score);
  },

  onVoteTag(e) {
    if (this.data.isSelf) return;
    api.call('voteTag', { playerId: this.data.targetId, tagId: e.currentTarget.dataset.id })
      .then(r => this.setData({ 'target': Object.assign({}, this.data.target, r.profile) }))
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  },

  onTagInput(e) { this.setData({ newTag: e.detail.value }); },

  onAddTag() {
    const text = this.data.newTag.trim();
    if (!text || this.data.isSelf) return;
    api.call('addTag', { playerId: this.data.targetId, text })
      .then(r => {
        this.setData({ newTag: '', 'target': Object.assign({}, this.data.target, r.profile) });
      })
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  }
});
