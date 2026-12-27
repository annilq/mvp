const api = require('../../utils/api');
const meta = require('../../utils/session-meta');

Page({
  data: {
    openid: '', error: '', loading: true,
    profile: { nickName: '', avatarUrl: '' },
    profileStats: {},
    isOperator: false,
    drawerOpen: false, createOpen: false,
    assignMode: 'captain', teamSize: 4,
    assignModeOptions: meta.ASSIGN_MODE_OPTIONS, sizeOptions: meta.TEAM_SIZE_OPTIONS,
    timeDate: '', timeClock: '19:00', location: '',
    period: 'all', year: new Date().getFullYear(), month: new Date().getMonth() + 1,
    years: [], yearIndex: 2, months: [1,2,3,4,5,6,7,8,9,10,11,12],
    stats: { matches: 0, wins: 0, winRate: 0, points: 0, fouls: 0, sessionCount: 0 },
    sessions: [],
    showAllSessions: false,
    sessionsTruncated: false
  },

  allSessions: [],

  onLoad() {
    const y = new Date().getFullYear();
    const years = [];
    for (let i = y - 3; i <= y + 1; i++) years.push(i);
    this.setData({ years, year: y, yearIndex: 2 }, () => this.login());
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 0 });
    if (this.data.openid) this.loadDashboard();
  },

  onPullDownRefresh() {
    if (!this.data.openid) { wx.stopPullDownRefresh(); return; }
    this.loadDashboard().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRetry() {
    this.setData({ error: '', loading: true }, () => {
      if (this.data.openid) this.loadDashboard(); else this.login();
    });
  },

  login() {
    wx.cloud.callFunction({ name: 'login' })
      .then(res => {
        const r = res.result || {};
        if (!r.openid) { this.setData({ loading: false, error: '获取身份失败' }); return; }
        getApp().globalData.openid = r.openid;
        getApp().globalData.playerId = r.player && r.player._id;
        this.setData({ openid: r.openid, profile: r.player || {}, loading: false }, () => {
          this.loadDashboard();
        });
      })
      .catch(() => {
        this._healed = false;
        this.setData({ loading: false, error: '云函数调用失败，请检查云开发环境' });
      });
  },

  loadDashboard() {
    return api.call('getDashboard', {
      period: this.data.period,
      year: this.data.period === 'all' ? 0 : this.data.year,
      month: this.data.period === 'month' ? this.data.month : 0
    }).then(r => {
      this._healed = false;
      const pad = n => String(n).padStart(2, '0');
      this.allSessions = (r.sessions || []).map(s => {
        const createdAt = new Date(s.createdAt && s.createdAt.$date || s.createdAt);
        return Object.assign({}, s, {
          createdAtText: (createdAt.getMonth() + 1) + '/' + createdAt.getDate() + ' ' + pad(createdAt.getHours()) + ':' + pad(createdAt.getMinutes()),
          timeText: meta.formatTimeShort(s.time),
          locationText: meta.normalizeLocation(s.location)
        });
      });
      this.setData({
        stats: r.stats,
        isOperator: !!r.isOperator,
        years: r.years && r.years.length ? r.years : this.data.years,
        sessions: this.allSessions.slice(0, 3),
        sessionsTruncated: !!r.sessionsTruncated
      });
      if (r.player) this.applyProfile(r.player);
      if (r.profileStats) this.setData({ profileStats: r.profileStats });
    }).catch(e => {
      if (e.code === 'PLAYER_NOT_FOUND' && !this._healed) {
        this._healed = true;
        this.setData({ error: '' });
        this.login();
        return;
      }
      this._healed = false;
      this.setData({ error: e.message });
    });
  },

  applyProfile(player) {
    api.resolveAvatar(player.avatarUrl).then(url => {
      this.setData({ profile: Object.assign({}, player, { avatarUrl: url }) });
    });
  },

  onOpenDrawer() { this.setData({ drawerOpen: true }); },
  onCloseDrawer() { this.setData({ drawerOpen: false }); },
  onDrawerSaved() { this.loadDashboard(); },
  onViewAll() {
    this.setData({ drawerOpen: false });
    wx.switchTab({ url: '/pages/evaluations/evaluations' });
  },
  onDrawerFeedback() {
    this.setData({ drawerOpen: false });
    wx.navigateTo({ url: '/pages/feedback/feedback' });
  },
  onViewFeedback() {
    this.setData({ drawerOpen: false });
    wx.navigateTo({ url: '/pages/feedback-list/feedback-list' });
  },

  onOpenCreate() { this.setData({ createOpen: true, timeDate: '', timeClock: '19:00', location: '' }); },
  onCloseCreate() { this.setData({ createOpen: false }); },
  onMode(e) { this.setData({ assignMode: e.currentTarget.dataset.mode }); },
  onSize(e) { this.setData({ teamSize: Number(e.currentTarget.dataset.size) }); },
  onTimeDate(e) { this.setData({ timeDate: e.detail.value }); },
  onTimeClock(e) { this.setData({ timeClock: e.detail.value }); },
  onLocation(e) { this.setData({ location: e.detail.value }); },

  onCreate() {
    if (this.data.createOpen) this.setData({ createOpen: false });
    wx.showLoading({ title: '创建中' });
    api.call('createSession', {
      assignMode: this.data.assignMode,
      teamSize: this.data.teamSize,
      time: meta.composeTime(this.data.timeDate, this.data.timeClock),
      location: this.data.location
    })
      .then(r => {
        wx.hideLoading();
        wx.navigateTo({ url: '/pages/session/session?id=' + r.session._id });
      })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onPeriod(e) {
    this.setData({ period: e.currentTarget.dataset.period }, () => this.loadDashboard());
  },
  onYear(e) {
    const idx = Number(e.detail.value);
    this.setData({ year: this.data.years[idx], yearIndex: idx }, () => this.loadDashboard());
  },
  onMonth(e) {
    this.setData({ month: Number(e.detail.value) }, () => this.loadDashboard());
  },

  onOpenSession(e) {
    wx.navigateTo({ url: '/pages/session/session?id=' + e.currentTarget.dataset.id });
  },

  onToggleAllSessions() {
    const showAllSessions = !this.data.showAllSessions;
    this.setData({
      showAllSessions,
      sessions: showAllSessions ? this.allSessions : this.allSessions.slice(0, 3)
    });
  }
});
