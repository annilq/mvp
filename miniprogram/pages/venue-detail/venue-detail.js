const api = require('../../utils/api');
const view = require('../../utils/venue-view');

// 页面只展示运营时间内真正排上号的时段，未开放的小时不再渲染，图例同步去掉
const SLOT_LEGEND = view.SLOT_LEGEND.filter(item => item.status !== 'closed');

// 长文本按需分页：只保留有内容的分类，默认打开第一项
function buildInfoTabs(venue) {
  const v = venue || {};
  return [
    { key: 'notices', text: '注意事项', on: !!v.notices },
    { key: 'description', text: '场馆介绍', on: !!v.description },
    { key: 'entrance', text: '入口视角', on: !!(v.entranceNote || v.layoutPhotoUrl) },
    { key: 'booking', text: '预约说明', on: !!v.bookingNote },
    { key: 'parking', text: '停车说明', on: !!v.parkingNote }
  ].filter(tab => tab.on).map(tab => ({ key: tab.key, text: tab.text }));
}

Page({
  data: {
    venueId: '',
    date: '',
    venue: null,
    courts: [],
    dates: view.dateOptions(),
    slotGroups: [],
    legend: SLOT_LEGEND,
    infoTabs: [],
    infoTab: '',
    truncated: false,
    canClaim: false,
    claiming: false,
    loading: true,
    error: '',
    authRequired: false
  },

  onLoad(options = {}) {
    this.setData({ venueId: options.venueId || options.id || '', date: options.date || view.todayDate() },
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
    return api.login().then(r => {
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
      this.setData({ venue: null, slotGroups: [], loading: false, error: '未找到场馆，请返回球场列表重新选择' });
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
        const labels = {};
        courtView.forEach(c => { labels[c._id] = c.displayLabel; });
        const slotGroups = view.groupSlotGrid(courts, r.slots || [], { style, labels })
          .map(group => Object.assign({}, group, {
            rows: group.rows.filter(row => row.status !== 'closed')
          }))
          .filter(group => group.rows.length);
        const ids = (Array.isArray(venue.photoIds) ? venue.photoIds : [])
          .concat(venue.layoutPhotoId ? [venue.layoutPhotoId] : []);
        const venueView = view.buildVenueView(venue, courts, {});
        const infoTabs = buildInfoTabs(venueView);
        const keepTab = infoTabs.some(tab => tab.key === this.data.infoTab);
        this.setData({
          venue: venueView,
          courts: courtView,
          slotGroups,
          infoTabs,
          infoTab: keepTab ? this.data.infoTab : (infoTabs.length ? infoTabs[0].key : ''),
          truncated: !!r.truncated,
          canClaim,
          loading: false,
          error: ''
        });
        return api.resolveAvatars(ids).then(urlMap => {
          this.setData({ venue: view.buildVenueView(venue, courts, urlMap) });
        });
      }).catch(e => {
        this.setData({ venue: null, courts: [], slotGroups: [], infoTabs: [], infoTab: '',
          truncated: false, canClaim: false, loading: false, error: e.message });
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

  onDateChange(e) {
    const date = e.detail && e.detail.value;
    if (date && date !== this.data.date) this.setData({ date }, () => this.load());
  },

  onInfoTab(e) {
    const tab = (e.currentTarget && e.currentTarget.dataset || {}).tab;
    if (!tab || tab === this.data.infoTab) return;
    if (!this.data.infoTabs.some(item => item.key === tab)) return;
    this.setData({ infoTab: tab });
  },

  onSlotTap(e) {
    const dataset = (e.currentTarget && e.currentTarget.dataset) || {};
    const status = dataset.status;
    if (status === 'open' && dataset.courtId && Number.isInteger(Number(dataset.hour))) {
      const hour = Number(dataset.hour);
      const group = (this.data.slotGroups || []).find(g => g && g.courtId === dataset.courtId);
      const hours = view.consecutiveOpenHours(group && group.rows, hour);
      wx.navigateTo({
        url: '/pages/reservation-apply/reservation-apply?venueId=' + encodeURIComponent(this.data.venueId)
          + '&courtId=' + encodeURIComponent(dataset.courtId)
          + '&date=' + encodeURIComponent(this.data.date)
          + '&hours=' + hours.join(',')
      });
      return;
    }
    const messages = {
      mine: '已申请，待确认',
      reserved: '已约',
      blocked: '该时段已锁场',
      closed: '该时段未开放或已闭馆',
      past: '该时段已过期'
    };
    wx.showToast({ title: messages[status] || '该时段不可预约', icon: 'none' });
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
