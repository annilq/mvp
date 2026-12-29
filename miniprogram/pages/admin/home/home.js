const api = require('../../../utils/api');

const STATUS_TEXT = { draft: '草稿', published: '已发布', offline: '已下架' };

function formatDate(value) {
  if (!value) return '';
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN') : '';
}

Page({
  data: { announcements: [], loading: true, error: '', truncated: false },

  onShow() { this.load(); },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true, error: '' });
    return api.call('listAnnouncements', { status: 'all' }).then(r => {
      const announcements = (r.announcements || []).map(a => ({
        _id: a._id,
        title: a.title,
        status: a.status,
        statusText: STATUS_TEXT[a.status] || '草稿',
        pinned: !!a.pinned,
        publishedAtText: formatDate(a.publishedAt || a.createdAt)
      }));
      this.setData({ announcements, truncated: !!r.truncated, loading: false });
    }).catch(e => {
      this.setData({ loading: false, error: e.message });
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
  }
});
