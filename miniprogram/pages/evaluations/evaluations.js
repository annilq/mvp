const api = require('../../utils/api');
const { SORT_DIMENSIONS, sortPlayers } = require('../../utils/player-ranking');

Page({
  data: {
    mode: 'list', meId: '', players: [], targetId: '', target: null, isSelf: false,
    starSlots: [1, 2, 3, 4, 5],
    newTag: '', error: '', loading: true,
    sortBy: 'winRate', sortDimensions: SORT_DIMENSIONS, statsTruncated: false,
    pageSize: 20, page: 1, total: 0, hasMore: false
  },

  sortedBy: { winRate: [], avgPoints: [] },
  pages: { winRate: 1, avgPoints: 1 },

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
    if (this.data.mode === 'detail' && this.data.targetId) this.loadDetail(this.data.targetId);
    else this.loadList();
  },

  loadList() {
    const loadId = (this._listLoadId || 0) + 1;
    this._listLoadId = loadId;
    return api.call('listPlayers').then(r => {
      const items = (r.players || []).map(p => Object.assign({}, p, {
        tagsView: (p.tags || []).map(t => t.count > 0 ? t.text + '+' + t.count : t.text)
      }));
      this.sortedBy = { winRate: sortPlayers(items, 'winRate'), avgPoints: sortPlayers(items, 'avgPoints') };
      this.pages = { winRate: 1, avgPoints: 1 };
      this.setData({
        mode: 'list', sortBy: this.data.sortBy, meId: r.meId,
        statsTruncated: !!r.truncated, error: '', loading: false
      });
      this.render(this.data.sortBy);
      return api.resolveAvatars(this.sortedBy.winRate.map(p => p.avatarUrl)).then(map => {
        if (this._listLoadId !== loadId) return;
        this.sortedBy.winRate.forEach(p => {
          const url = map[p.avatarUrl];
          if (url) p.avatarUrl = url;
          this.sortedBy.avgPoints.forEach(q => { if (q._id === p._id && url) q.avatarUrl = url; });
        });
        this.render(this.data.sortBy);
      });
    }).catch(e => this.setData({ loading: false, error: e.message }));
  },

  render(dim) {
    const page = this.pages[dim] || 1;
    const list = this.sortedBy[dim] || [];
    const end = Math.min(page * this.data.pageSize, list.length);
    this.setData({ players: list.slice(0, end), page, total: list.length, hasMore: end < list.length });
  },

  onSortChange(e) {
    const key = e.currentTarget.dataset.key;
    this.pages[this.data.sortBy] = this.data.page;
    this.pages[key] = Math.max(this.pages[key] || 1, this.data.page);
    this.setData({ sortBy: key });
    this.render(key);
  },

  onLoadMore() {
    if (!this.data.hasMore) return;
    this.pages[this.data.sortBy] = this.data.page + 1;
    this.render(this.data.sortBy);
  },

  onReachBottom() {
    if (this.data.mode === 'list' && !this.data.loading && !this.data.error) this.onLoadMore();
  },

  loadDetail(id) {
    this._listLoadId = (this._listLoadId || 0) + 1;
    this.setData({ mode: 'detail', targetId: id, error: '', loading: true });
    const ensureMe = this.data.meId || (getApp().globalData && getApp().globalData.playerId)
      ? Promise.resolve(this.data.meId || getApp().globalData.playerId)
      : api.login().then(r => {
        const me = (r.player && r.player._id) || '';
        getApp().globalData.playerId = me;
        this.setData({ meId: me });
        return me;
      });
    return Promise.all([ensureMe, api.call('getPlayerProfile', { playerId: id })]).then(([me, r]) => {
      if (this.data.targetId !== id) return;
      this.setData({ mode: 'detail', targetId: id, target: r.player, isSelf: !!me && id === me, error: '', loading: false });
      return api.resolveAvatar(r.player.avatarUrl).then(url => {
        if (this.data.targetId === id) this.setData({ 'target.avatarUrl': url });
      });
    }).catch(e => {
      if (this.data.targetId === id) this.setData({ mode: 'detail', target: null, loading: false, error: e.message });
    });
  },

  onBack() { this.loadList(); },
  onOpenPlayer(e) { this.loadDetail(e.currentTarget.dataset.id); },
  onGoHome() { wx.switchTab({ url: '/pages/index/index' }); },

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
    if (!text) { wx.showToast({ title: '请填写标签内容', icon: 'none' }); return; }
    if (this.data.isSelf) return;
    if (Array.from(text).length > 10) { wx.showToast({ title: '标签不能超过 10 个字', icon: 'none' }); return; }
    api.call('addTag', { playerId: this.data.targetId, text })
      .then(r => {
        this.setData({ newTag: '', 'target': Object.assign({}, this.data.target, r.profile) });
      })
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  }
});
