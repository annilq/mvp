const api = require('../../utils/api');

Page({
  data: {
    mode: 'list', meId: '', players: [], targetId: '', target: null,
    starSlots: [1, 2, 3, 4, 5],
    newTag: '', error: ''
  },

  onLoad(options) {
    if (options.id) {
      this.loadDetail(options.id);
    } else {
      this.loadList();
    }
  },

  loadList() {
    api.call('listPlayers').then(r => {
      const items = (r.players || []).map(p => Object.assign({}, p, {
        tagsView: (p.tags || []).map(t => t.count > 0 ? t.text + '+' + t.count : t.text)
      }));
      this.setData({ mode: 'list', players: items, meId: r.meId, error: '' });
      items.forEach(p => api.resolveAvatar(p.avatarUrl).then(url => {
        const idx = this.data.players.findIndex(x => x._id === p._id);
        if (idx >= 0) this.setData({ ['players[' + idx + '].avatarUrl']: url });
      }));
    }).catch(e => this.setData({ error: e.message }));
  },

  loadDetail(id) {
    api.call('getPlayerProfile', { playerId: id }).then(r => {
      this.setData({ mode: 'detail', targetId: id, target: r.player, error: '' });
      api.resolveAvatar(r.player.avatarUrl).then(url => {
        if (this.data.targetId === id) this.setData({ 'target.avatarUrl': url });
      });
    }).catch(e => this.setData({ error: e.message }));
  },

  onBack() { this.loadList(); },
  onOpenPlayer(e) { this.loadDetail(e.currentTarget.dataset.id); },

  onRate(e) {
    const score = Number(e.currentTarget.dataset.score);
    api.call('ratePlayer', { playerId: this.data.targetId, score })
      .then(r => this.setData({ 'target': Object.assign({}, this.data.target, r.profile) }))
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  },

  onVoteTag(e) {
    api.call('voteTag', { playerId: this.data.targetId, tagId: e.currentTarget.dataset.id })
      .then(r => this.setData({ 'target': Object.assign({}, this.data.target, r.profile) }))
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  },

  onTagInput(e) { this.setData({ newTag: e.detail.value }); },

  onAddTag() {
    const text = this.data.newTag.trim();
    if (!text) return;
    api.call('addTag', { playerId: this.data.targetId, text })
      .then(r => {
        this.setData({ newTag: '', 'target': Object.assign({}, this.data.target, r.profile) });
      })
      .catch(e => wx.showToast({ title: e.message, icon: 'none' }));
  }
});
