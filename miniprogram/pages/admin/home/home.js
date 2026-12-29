const api = require('../../utils/api');

function formatDate(raw) {
  const d = new Date(raw && raw.$date ? raw.$date : raw);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

Page({
  data: {
    applications: [], loading: false, error: '', truncated: false,
    rejectOpen: false, rejectOpenid: '', rejectAction: 'reject', rejectReason: '',
    grantOpen: false, grantOpenid: '', grantVenueIds: ''
  },

  onShow() { this.loadApplications(); },

  onPullDownRefresh() {
    this.loadApplications().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRetry() { this.loadApplications(); },

  loadApplications() {
    this.setData({ loading: true, error: '' });
    return api.call('listVenueApplications', {})
      .then(r => {
        const applications = (r.applications || []).map(a => Object.assign({}, a, {
          createdText: formatDate(a.createdAt),
          statusText: a.status === 'active' ? '已授权' : (a.status === 'pending' ? '申请中' : '已停用')
        }));
        this.setData({ applications, truncated: !!r.truncated, loading: false });
      })
      .catch(e => { this.setData({ error: e.message, loading: false }); });
  },

  onApprove(e) {
    const openid = e.currentTarget.dataset.openid;
    wx.showLoading({ title: '审批中', mask: true });
    api.call('approveVenueOperator', { openid })
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: '已通过', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenReject(e) {
    this.setData({
      rejectOpen: true, rejectOpenid: e.currentTarget.dataset.openid,
      rejectAction: e.currentTarget.dataset.action || 'reject', rejectReason: ''
    });
  },

  onRejectReason(e) { this.setData({ rejectReason: e.detail.value }); },

  onCancelReject() { this.setData({ rejectOpen: false, rejectReason: '' }); },

  onConfirmReject() {
    const reason = this.data.rejectReason.trim();
    if (!reason) { wx.showToast({ title: '请填写原因', icon: 'none' }); return; }
    wx.showLoading({ title: '提交中', mask: true });
    api.call('disableVenueOperator', { openid: this.data.rejectOpenid, reviewReason: reason })
      .then(() => {
        wx.hideLoading();
        this.setData({ rejectOpen: false, rejectReason: '' });
        wx.showToast({ title: this.data.rejectAction === 'disable' ? '已停用' : '已拒绝', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenGrant(e) {
    this.setData({ grantOpen: true, grantOpenid: e.currentTarget.dataset.openid, grantVenueIds: '' });
  },

  onGrantVenueIds(e) { this.setData({ grantVenueIds: e.detail.value }); },

  onCancelGrant() { this.setData({ grantOpen: false, grantVenueIds: '' }); },

  onConfirmGrant() {
    const venueIds = this.data.grantVenueIds.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    if (!venueIds.length) { wx.showToast({ title: '请填写场馆 ID', icon: 'none' }); return; }
    wx.showLoading({ title: '授权中', mask: true });
    api.call('grantVenueAccess', { openid: this.data.grantOpenid, venueIds })
      .then(() => {
        wx.hideLoading();
        this.setData({ grantOpen: false, grantVenueIds: '' });
        wx.showToast({ title: '已追加场馆', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  }
});
