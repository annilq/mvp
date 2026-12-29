const api = require('../../utils/api');
const view = require('../../utils/venue-view');

Page({
  data: {
    venueId: '',
    date: '',
    venue: null,
    courts: [],
    canClaim: false,
    claiming: false,
    loading: true,
    error: '',
    authRequired: false
  },

  onLoad(options = {}) {
    this.setData({ venueId: options.id || '', date: options.date || view.todayDate() },
      () => this.load());
  },

  onPullDownRefresh() {
    if (!this.isAuthenticated() || !this.data.venueId) { wx.stopPullDownRefresh(); return; }
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  isAuthenticated() {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.openid);
  },

  login() {
    return wx.cloud.callFunction({ name: 'login' }).then(res => {
      const r = res.result || {};
      if (!r.openid) throw new Error('获取身份失败，请稍后重试');
      const app = getApp();
      if (app && app.globalData) app.globalData.openid = r.openid;
      this.setData({ authRequired: false });
      return this.load();
    }).catch(e => {
      this.setData({ loading: false, error: e.message || '登录失败，请稍后重试' });
    });
  },

  load() {
    if (!this.isAuthenticated()) {
      this.setData({ venue: null, loading: false, authRequired: true, error: '请先登录后再查看场馆详情' });
      return Promise.resolve();
    }
    if (!this.data.venueId) {
      this.setData({ venue: null, loading: false, error: '缺少场馆编号，请从列表重新进入' });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '', authRequired: false });
    return Promise.all([
      api.call('getVenueDetail', { venueId: this.data.venueId, date: this.data.date }),
      api.call('getDashboard').catch(() => null)
    ])
      .then(([r, dash]) => {
        const venue = r.venue || {};
        const caps = (dash && dash.capabilities) || {};
        const canClaim = !!(caps.isVenueOperator && venue.status === 'active'
          && venue.isPaid === true && venue.claimStatus === 'unclaimed');
        const courts = (r.courts || []).filter(c => c && c.status === 'active')
          .sort((a, b) => (a.entranceOrder || 0) - (b.entranceOrder || 0));
        const style = venue.courtLabelStyle || 'number';
        const courtView = courts.map(c => Object.assign({}, c, {
          displayLabel: view.formatCourtLabel(c, style)
        }));
        const ids = (Array.isArray(venue.photoIds) ? venue.photoIds : [])
          .concat(venue.layoutPhotoId ? [venue.layoutPhotoId] : []);
        return api.resolveAvatars(ids).then(urlMap => {
          this.setData({
            venue: view.buildVenueView(venue, courts, urlMap),
            courts: courtView,
            canClaim,
            loading: false,
            error: ''
          });
        });
      }).catch(e => {
        this.setData({ venue: null, courts: [], canClaim: false, loading: false, error: e.message });
      });
  },

  onClaimVenue() {
    if (this.data.claiming || !this.data.canClaim) return;
    this.setData({ claiming: true });
    return api.call('claimVenue', { venueId: this.data.venueId })
      .then(() => {
        this.setData({ claiming: false });
        wx.showToast({ title: '认领成功', icon: 'success' });
        return this.load();
      })
      .catch(e => {
        this.setData({ claiming: false });
        wx.showToast({ title: e.message, icon: 'none' });
      });
  },

  onPreviewImage(e) {
    const dataset = (e.currentTarget && e.currentTarget.dataset) || {};
    const urls = dataset.urls || (this.data.venue && this.data.venue.photoUrls) || [];
    if (!urls.length) return;
    wx.previewImage({ urls, current: dataset.current || urls[0] });
  },

  onPreviewLayout() {
    const url = this.data.venue && this.data.venue.layoutPhotoUrl;
    if (!url) return;
    wx.previewImage({ urls: [url], current: url });
  },

  onOpenLocation() {
    const v = this.data.venue;
    if (!v || !v.hasLocation) return;
    wx.openLocation({
      latitude: v.latitude,
      longitude: v.longitude,
      name: v.locationName || v.name,
      address: v.address,
      scale: 18
    });
  },

  onCallPhone() {
    const phone = this.data.venue && this.data.venue.contactPhone;
    if (!phone) return;
    wx.makePhoneCall({ phoneNumber: phone });
  },

  onCopyWechat() {
    const wechat = this.data.venue && this.data.venue.contactWechat;
    if (!wechat) return;
    wx.setClipboardData({
      data: wechat,
      success: () => wx.showToast({ title: '微信号已复制', icon: 'none' })
    });
  }
});
