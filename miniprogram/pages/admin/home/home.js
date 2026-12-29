const api = require('../../../utils/api');

const STATUS_TEXT = { draft: '草稿', published: '已发布', offline: '已下架' };
const VENUE_STATUS_TEXT = { pending: '待审核', active: '已上线', disabled: '已停用' };
const VENUE_FIELD_LABELS = {
  photoIds: '场馆照片', layoutPhotoId: '入口视角示意图', operatorContact: '运营者联系人',
  contactPhone: '联系电话', contactWechat: '联系微信', description: '场馆介绍',
  notices: '注意事项', entranceNote: '入口视角说明', location: '位置与坐标'
};

function venueFieldText(value, key) {
  if (key === 'photoIds') return (Array.isArray(value) ? value.length : 0) + ' 张';
  if (key === 'layoutPhotoId') return value ? '有' : '无';
  if (key === 'location') return (value && value.address) || '未填写';
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return '未填写';
  return Array.from(s).length > 60 ? Array.from(s).slice(0, 60).join('') + '…' : s;
}

function formatAnnouncementDate(value) {
  if (!value) return '';
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN') : '';
}

function formatDate(raw) {
  const d = new Date(raw && raw.$date ? raw.$date : raw);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

Page({
  data: {
    announcements: [], announcementLoading: true, announcementError: '', announcementTruncated: false,
    applications: [], applicationLoading: false, applicationError: '', applicationTruncated: false,
    rejectOpen: false, rejectOpenid: '', rejectAction: 'reject', rejectReason: '',
    grantOpen: false, grantOpenid: '', grantVenueIds: '',
    venues: [], venueLoading: false, venueError: '', venueTruncated: false,
    venueRejectOpen: false, venueRejectId: '', venueRejectName: '', venueRejectReason: ''
  },

  onShow() {
    this.load();
    this.loadApplications();
    this.loadVenues();
  },

  onPullDownRefresh() {
    Promise.all([this.load(), this.loadApplications(), this.loadVenues()])
      .then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  loadVenues() {
    this.setData({ venueLoading: true, venueError: '' });
    return api.call('listVenues', { review: true }).then(r => {
      const venues = (r.venues || []).map(v => {
        const pendingUpdate = v.pendingUpdate || {};
        const diffs = Object.keys(pendingUpdate).map(key => ({
          key, label: VENUE_FIELD_LABELS[key] || key,
          oldText: venueFieldText(v[key], key),
          newText: venueFieldText(pendingUpdate[key], key)
        }));
        return Object.assign({}, v, {
          statusText: VENUE_STATUS_TEXT[v.status] || '待审核',
          createdText: formatDate(v.createdAt),
          hasPendingUpdate: diffs.length > 0,
          diffs
        });
      }).filter(v => v.status === 'pending' || v.hasPendingUpdate);
      this.setData({ venues, venueTruncated: !!r.truncated, venueLoading: false });
    }).catch(e => {
      this.setData({ venueLoading: false, venueError: e.message });
    });
  },

  onCreateVenue() {
    wx.navigateTo({ url: '/pages/admin/venue-edit/venue-edit' });
  },

  onEditVenue(e) {
    wx.navigateTo({ url: '/pages/admin/venue-edit/venue-edit?id=' + e.currentTarget.dataset.id });
  },

  onApproveVenue(e) {
    wx.showLoading({ title: '审核中', mask: true });
    api.call('reviewVenue', { venueId: e.currentTarget.dataset.id, action: 'approve' })
      .then(() => { wx.hideLoading(); wx.showToast({ title: '已通过', icon: 'none' }); return this.loadVenues(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenVenueReject(e) {
    this.setData({
      venueRejectOpen: true, venueRejectId: e.currentTarget.dataset.id,
      venueRejectName: e.currentTarget.dataset.name || '', venueRejectReason: ''
    });
  },

  onVenueRejectReason(e) { this.setData({ venueRejectReason: e.detail.value }); },

  onCancelVenueReject() { this.setData({ venueRejectOpen: false, venueRejectReason: '' }); },

  onConfirmVenueReject() {
    const reason = this.data.venueRejectReason.trim();
    if (!reason) { wx.showToast({ title: '请填写拒绝原因', icon: 'none' }); return; }
    wx.showLoading({ title: '提交中', mask: true });
    api.call('reviewVenue', { venueId: this.data.venueRejectId, action: 'reject', reason })
      .then(() => {
        wx.hideLoading();
        this.setData({ venueRejectOpen: false, venueRejectReason: '' });
        wx.showToast({ title: '已拒绝', icon: 'none' });
        return this.loadVenues();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  load() {
    this.setData({ announcementLoading: true, announcementError: '' });
    return api.call('listAnnouncements', { status: 'all' }).then(r => {
      const announcements = (r.announcements || []).map(a => ({
        _id: a._id,
        title: a.title,
        status: a.status,
        statusText: STATUS_TEXT[a.status] || '草稿',
        pinned: !!a.pinned,
        publishedAtText: formatAnnouncementDate(a.publishedAt || a.createdAt)
      }));
      this.setData({ announcements, announcementTruncated: !!r.truncated,
        announcementLoading: false });
    }).catch(e => {
      this.setData({ announcementLoading: false, announcementError: e.message });
    });
  },

  onCreate() {
    wx.navigateTo({ url: '/pages/admin/announcement-edit/announcement-edit' });
  },

  onEdit(e) {
    wx.navigateTo({ url: '/pages/admin/announcement-edit/announcement-edit?id=' + e.currentTarget.dataset.id });
  },

  onToggleStatus(e) {
    const { id, status } = e.currentTarget.dataset;
    const next = status === 'published' ? 'offline' : 'published';
    wx.showLoading({ title: '处理中', mask: true });
    api.call('setAnnouncementStatus', { announcementId: id, status: next })
      .then(() => { wx.hideLoading(); this.load(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onTogglePin(e) {
    const { id, pinned } = e.currentTarget.dataset;
    const isPinned = pinned === true || pinned === 'true';
    wx.showLoading({ title: '处理中', mask: true });
    api.call('updateAnnouncement', { announcementId: id, pinned: !isPinned })
      .then(() => { wx.hideLoading(); this.load(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onRetry() { return this.loadApplications(); },

  loadApplications() {
    this.setData({ applicationLoading: true, applicationError: '' });
    return api.call('listVenueApplications', {})
      .then(r => {
        const applications = (r.applications || []).map(a => Object.assign({}, a, {
          createdText: formatDate(a.createdAt),
          statusText: a.status === 'active' ? '已授权' : (a.status === 'pending' ? '申请中' : '已停用')
        }));
        this.setData({ applications, applicationTruncated: !!r.truncated, applicationLoading: false });
      })
      .catch(e => { this.setData({ applicationError: e.message, applicationLoading: false }); });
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
