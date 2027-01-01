const api = require('../../utils/api');
const meta = require('../../utils/session-meta');
const LOAD_CACHE_MS = 60000;

Page({
  data: {
    openid: '', error: '', loading: true,
    profile: { nickName: '', avatarUrl: '' },
    profileStats: {},
    isOperator: false,
    capabilities: { isOperator: false, isVenueOperator: false, venueIds: [] },
    drawerOpen: false, createOpen: false,
    assignMode: 'captain', teamSize: 4,
    assignModeOptions: meta.ASSIGN_MODE_OPTIONS, sizeOptions: meta.TEAM_SIZE_OPTIONS,
    timeDate: '', timeClock: '19:00', location: '',
    venueMode: 'manual', venueId: '', venueName: '', venues: [], venueNames: [], venueIndex: 0,
    period: 'all', year: new Date().getFullYear(), month: new Date().getMonth() + 1,
    statsTruncated: false,
    years: [], yearIndex: 2, months: [1,2,3,4,5,6,7,8,9,10,11,12],
    stats: { matches: 0, wins: 0, winRate: 0, points: 0, fouls: 0, sessionCount: 0 },
    sessions: [],
    banners: [], bannerIndex: 0, bannerTitle: '', bannerAnim: {}
  },

  onLoad() {
    const y = new Date().getFullYear();
    const years = [];
    for (let i = y - 3; i <= y + 1; i++) years.push(i);
    this.setData({ years, year: y, yearIndex: 2 }, () => {
      this.login();
      this.loadBanner();
    });
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 0 });
    if (this.data.openid) {
      this.loadDashboard();
      this.loadBanner();
    }
  },

  onHide() { this.stopBanner(); },
  onUnload() { this.stopBanner(); },

  onPullDownRefresh() {
    if (!this.data.openid) { wx.stopPullDownRefresh(); return; }
    Promise.all([this.loadDashboard(true), this.loadBanner(true)])
      .then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRetry() {
    this.setData({ error: '', loading: true }, () => {
      if (this.data.openid) {
        this.loadDashboard(true);
        this.loadBanner(true);
      } else {
        this.login();
        this.loadBanner(true);
      }
    });
  },

  login() {
    api.login()
      .then(r => {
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

  loadDashboard(force) {
    if (!force && this._dashboardLoadedAt && Date.now() - this._dashboardLoadedAt < LOAD_CACHE_MS) {
      return Promise.resolve();
    }
    const loadId = (this._dashboardLoadId || 0) + 1;
    this._dashboardLoadId = loadId;
    return api.call('getDashboard', {
      period: this.data.period,
      year: this.data.period === 'all' ? 0 : this.data.year,
      month: this.data.period === 'month' ? this.data.month : 0
    }).then(r => {
      if (this._dashboardLoadId !== loadId) return;
      this._dashboardLoadedAt = Date.now();
      this._healed = false;
      this.setData({
        stats: r.stats,
        statsTruncated: !!r.statsTruncated,
        capabilities: r.capabilities || this.data.capabilities,
        isOperator: !!(r.capabilities && r.capabilities.isOperator),
        years: r.years && r.years.length ? r.years : this.data.years,
        sessions: (r.sessions || []).slice(0, 3).map(s => Object.assign({}, s, {
          timeText: meta.formatTimeShort(s.time),
          locationText: meta.normalizeLocation(s.location)
        }))
      });
      this.loadBanner();
      if (r.player) this.applyProfile(r.player);
      if (r.profileStats) this.setData({ profileStats: r.profileStats });
    }).catch(e => {
      if (this._dashboardLoadId !== loadId) return;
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

  loadBanner(force) {
    if (!force && this._bannerLoadedAt && Date.now() - this._bannerLoadedAt < LOAD_CACHE_MS) {
      return Promise.resolve();
    }
    if (this._bannerPromise) return this._bannerPromise;
    const loadId = (this._bannerLoadId || 0) + 1;
    this._bannerLoadId = loadId;
    const request = api.call('getAnnouncementBanner').then(r => {
      if (this._bannerLoadId !== loadId) return;
      this._bannerLoadedAt = Date.now();
      const banners = r.banners || [];
      this.setData({ banners, bannerIndex: 0, bannerTitle: banners.length ? banners[0].title : '' },
        () => this.scheduleBanner());
    }).catch(() => {
      if (this._bannerLoadId !== loadId) return;
      this.stopBanner();
      this.setData({ banners: [], bannerIndex: 0, bannerTitle: '' });
    }).finally(() => {
      if (this._bannerPromise === request) this._bannerPromise = null;
    });
    this._bannerPromise = request;
    return request;
  },

  scheduleBanner() {
    this.stopBanner();
    if (this.data.banners.length < 2) return;
    this._bannerTimer = setInterval(() => this.flipBanner(), 3200);
  },

  stopBanner() {
    if (this._bannerTimer) { clearInterval(this._bannerTimer); this._bannerTimer = null; }
  },

  flipBanner() {
    const next = (this.data.bannerIndex + 1) % this.data.banners.length;
    const out = wx.createAnimation({ duration: 180, timingFunction: 'ease-in' });
    out.translateY(-24).opacity(0).step();
    this.setData({ bannerAnim: out.export() }, () => {
      const enter = wx.createAnimation({ duration: 0 });
      enter.translateY(24).opacity(0).step();
      this.setData({ bannerIndex: next, bannerTitle: this.data.banners[next].title, bannerAnim: enter.export() }, () => {
        const show = wx.createAnimation({ duration: 220, timingFunction: 'ease-out' });
        show.translateY(0).opacity(1).step();
        this.setData({ bannerAnim: show.export() });
      });
    });
  },

  onBannerTap() {
    const cur = this.data.banners[this.data.bannerIndex];
    if (cur) wx.navigateTo({ url: '/pages/announcement-detail/announcement-detail?id=' + cur._id });
  },

  onBannerAll() {
    wx.navigateTo({ url: '/pages/announcement-list/announcement-list' });
  },

  onShareAppMessage() {
    return {
      title: 'themvpis · 微信群篮球约球',
      path: '/pages/index/index'
    };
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
  onAdminHome() {
    this.setData({ drawerOpen: false });
    wx.navigateTo({ url: '/pages/admin/home/home' });
  },
  onVenueApply() {
    this.setData({ drawerOpen: false });
    wx.navigateTo({ url: '/pages/venue-apply/venue-apply' });
  },
  onMyVenues() {
    this.setData({ drawerOpen: false });
    wx.navigateTo({ url: '/pages/operator/venue-manage' });
  },

  loadActiveVenues() {
    return api.call('listVenues').then(r => {
      const venues = (r.venues || []).filter(v => v && v.status === 'active');
      this.setData({ venues, venueNames: venues.map(v => v.name || ''), venueIndex: 0 });
    }).catch(() => {
      this.setData({ venues: [], venueNames: [], venueIndex: 0 });
    });
  },

  onOpenCreate() {
    this.setData({ createOpen: true, timeDate: '', timeClock: '19:00', location: '',
      venueMode: 'manual', venueId: '', venueName: '', venueIndex: 0 });
    return this.loadActiveVenues();
  },
  onCloseCreate() { this.setData({ createOpen: false }); },
  onMode(e) { this.setData({ assignMode: e.currentTarget.dataset.mode }); },
  onSize(e) { this.setData({ teamSize: Number(e.currentTarget.dataset.size) }); },
  onTimeDate(e) { this.setData({ timeDate: e.detail.value }); },
  onTimeClock(e) { this.setData({ timeClock: e.detail.value }); },
  onLocation(e) { this.setData({ location: e.detail.value }); },
  onVenueMode(e) {
    const mode = e.currentTarget.dataset.mode === 'venue' ? 'venue' : 'manual';
    this.setData({ venueMode: mode, location: '', venueId: '', venueName: '', venueIndex: 0 });
  },
  onVenuePick(e) {
    const idx = Number(e.detail.value) || 0;
    const venue = this.data.venues[idx];
    if (venue) this.setData({ venueIndex: idx, venueId: venue._id, venueName: venue.name || '' });
  },

  onCreate() {
    if (this.data.createOpen) this.setData({ createOpen: false });
    wx.showLoading({ title: '创建中' });
    const payload = {
      assignMode: this.data.assignMode,
      teamSize: this.data.teamSize,
      time: meta.composeTime(this.data.timeDate, this.data.timeClock)
    };
    if (this.data.venueMode === 'venue' && this.data.venueId) payload.venueId = this.data.venueId;
    else payload.location = this.data.location;
    return api.call('createSession', payload)
      .then(r => {
        wx.hideLoading();
        wx.navigateTo({ url: '/pages/session/session?id=' + r.session._id });
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ createOpen: true });
        wx.showToast({ title: e.message, icon: 'none' });
      });
  },

  onPeriod(e) {
    this.setData({ period: e.currentTarget.dataset.period }, () => this.loadDashboard(true));
  },
  onYear(e) {
    const idx = Number(e.detail.value);
    this.setData({ year: this.data.years[idx], yearIndex: idx }, () => this.loadDashboard(true));
  },
  onMonth(e) {
    this.setData({ month: Number(e.detail.value) }, () => this.loadDashboard(true));
  },

  onOpenSession(e) {
    wx.navigateTo({ url: '/pages/session/session?id=' + e.currentTarget.dataset.id });
  },

  onOpenSessionList() {
    wx.navigateTo({ url: '/pages/session-list/session-list' });
  }
});
