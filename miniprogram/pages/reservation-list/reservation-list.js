const api = require('../../utils/api');

const STATUS_TEXT = {
  applied: '已申请，待确认',
  confirmed: '已确认',
  rejected: '已拒绝',
  expired: '已过期',
  cancelled: '已取消'
};

function isFutureStart(item, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((item && item.date) || '');
  const h = /^(\d{1,2}):/.exec((item && item.start) || '');
  if (!m || !h) return false;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(h[1]), 0, 0).getTime() > now.getTime();
}

Page({
  data: {
    reservations: [],
    statusText: STATUS_TEXT,
    loading: true,
    error: '',
    authRequired: false
  },

  onShow() {
    this.load();
  },

  onPullDownRefresh() {
    if (!this.isAuthenticated()) { wx.stopPullDownRefresh(); return; }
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
      this.setData({ reservations: [], loading: false, authRequired: true, error: '请先登录后再查看我的预约' });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '', authRequired: false });
    return api.call('listReservations', { scope: 'mine' }).then(r => {
      const reservations = (r.reservations || []).map(item => Object.assign({}, item, {
        statusText: STATUS_TEXT[item.status] || '已申请，待确认',
        timeRange: item.start && item.end ? item.start + '-' + item.end : '',
        canWithdraw: item.status === 'applied' && isFutureStart(item),
        canCancel: item.status === 'confirmed' && isFutureStart(item)
      }));
      this.setData({ reservations, truncated: !!r.truncated, loading: false, error: '' });
    }).catch(e => {
      this.setData({ reservations: [], loading: false, error: e.message });
    });
  },

  onOpenVenue(e) {
    const id = ((e.currentTarget || {}).dataset || {}).venueId;
    if (!id) return;
    wx.navigateTo({ url: '/pages/venue-detail/venue-detail?id=' + id });
  },

  confirmCancel(item, title) {
    if (!item) return;
    wx.showModal({
      title,
      content: item.date + ' ' + (item.timeRange || ''),
      editable: true,
      placeholderText: '选填取消原因',
      success: res => {
        if (!res || !res.confirm) return;
        const data = { reservationId: item._id };
        const reason = String((res.content || '').trim());
        if (reason) data.cancelReason = reason;
        api.call('cancelReservation', data).then(() => {
          wx.showToast({ title: title === '撤回申请' ? '已撤回申请' : '已取消预约', icon: 'none' });
          return this.load();
        }).catch(err => {
          wx.showToast({ title: err.message, icon: 'none' });
        });
      }
    });
  },

  onWithdrawReservation(e) {
    const idx = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    this.confirmCancel((this.data.reservations || [])[idx], '撤回申请');
  },

  onCancelReservation(e) {
    const idx = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    this.confirmCancel((this.data.reservations || [])[idx], '取消预约');
  }
});
