const api = require('../../utils/api');

function formatDate(value) {
  if (!value) return '';
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN') : '';
}

Page({
  data: { announcements: [], loading: true, error: '', truncated: false },

  onLoad() { this.load(); },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true, error: '' });
    return api.call('listAnnouncements').then(r => {
      const announcements = (r.announcements || []).map(a => ({
        _id: a._id,
        title: a.title,
        pinned: !!a.pinned,
        publishedAtText: formatDate(a.publishedAt || a.createdAt)
      }));
      this.setData({ announcements, truncated: !!r.truncated, loading: false });
    }).catch(e => {
      this.setData({ loading: false, error: e.message });
    });
  },

  onOpenDetail(e) {
    wx.navigateTo({ url: '/pages/announcement-detail/announcement-detail?id=' + e.currentTarget.dataset.id });
  }
});
