const api = require('../../utils/api');

Page({
  data: {
    openid: '', error: '',
    assignMode: 'captain', teamSize: 4,
    period: 'year', year: new Date().getFullYear(), month: new Date().getMonth() + 1,
    years: [], yearIndex: 0, months: [1,2,3,4,5,6,7,8,9,10,11,12],
    stats: { games: 0, wins: 0, winRate: 0, points: 0, fouls: 0, sessions: 0 },
    sessions: [], profile: { nickName: '', avatarUrl: '' }
  },

  onLoad() {
    const y = new Date().getFullYear();
    const years = [];
    for (let i = y - 3; i <= y + 1; i++) years.push(i);
    this.setData({ years, year: y, yearIndex: 2 }, () => this.login());
  },

  onShow() { if (this.data.openid) this.loadAll(); },

  login() {
    wx.cloud.callFunction({ name: 'login' })
      .then(res => {
        const r = res.result || {};
        if (!r.openid) { this.setData({ error: '获取身份失败' }); return; }
        getApp().globalData.openid = r.openid;
        getApp().globalData.playerId = r.player && r.player._id;
        this.setData({ openid: r.openid, profile: r.player || {} }, () => this.loadAll());
      })
      .catch(() => this.setData({ error: '云函数调用失败，请检查云开发环境' }));
  },

  loadAll() {
    this.loadStats();
    this.loadSessions();
  },

  loadStats() {
    api.call('getStats', { year: this.data.year, month: this.data.period === 'month' ? this.data.month : null })
      .then(r => this.setData({ stats: r.stats }))
      .catch(e => this.setData({ error: e.message }));
  },

  loadSessions() {
    api.call('listSessions')
      .then(r => {
        const sessions = (r.sessions || []).map(s => Object.assign({}, s, {
          createdAtText: new Date(s.createdAt.$date || s.createdAt).toLocaleString('zh-CN'),
          teamCount: Object.keys(s.teams || {}).length
        }));
        this.setData({ sessions });
      })
      .catch(e => this.setData({ error: e.message }));
  },

  onPeriod(e) { this.setData({ period: e.currentTarget.dataset.period }, () => this.loadStats()); },
  onYear(e) {
    const idx = Number(e.detail.value);
    this.setData({ year: this.data.years[idx], yearIndex: idx }, () => this.loadStats());
  },
  onMonth(e) { this.setData({ month: Number(e.detail.value) }, () => this.loadStats()); },
  onMode(e) { this.setData({ assignMode: e.currentTarget.dataset.mode }); },
  onSize(e) { this.setData({ teamSize: Number(e.currentTarget.dataset.size) }); },

  onCreate() {
    wx.showLoading({ title: '创建中' });
    api.call('createSession', { assignMode: this.data.assignMode, teamSize: this.data.teamSize })
      .then(r => {
        wx.hideLoading();
        wx.navigateTo({ url: '/pages/session/session?id=' + r.session._id });
      })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onOpenSession(e) {
    wx.navigateTo({ url: '/pages/session/session?id=' + e.currentTarget.dataset.id });
  },

  onProfile() { wx.navigateTo({ url: '/pages/profile/profile' }); }
});
