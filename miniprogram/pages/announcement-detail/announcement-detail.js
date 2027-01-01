const api = require('../../utils/api');

function formatDate(value) {
  if (!value) return '';
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN') : '';
}

Page({
  data: { announcement: null, loading: true, error: '', missing: false },

  onLoad(options) {
    this.announcementId = options && options.id ? options.id : '';
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true, error: '', missing: false });
    return api.call('listAnnouncements').then(r => {
      const found = (r.announcements || []).find(a => a._id === this.announcementId);
      if (!found) {
        this.setData({ announcement: null, loading: false, missing: true, error: '公告不存在或已下架' });
        return;
      }
      this.setData({
        announcement: {
          _id: found._id,
          title: found.title,
          content: found.content,
          pinned: !!found.pinned,
          publishedAtText: formatDate(found.publishedAt || found.createdAt)
        },
        loading: false
      });
    }).catch(e => {
      this.setData({ loading: false, error: e.message });
    });
  },

  onViewAll() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    const prev = pages.length > 1 ? pages[pages.length - 2] : null;
    if (prev && prev.route === 'pages/announcement-list/announcement-list') wx.navigateBack();
    else wx.navigateTo({ url: '/pages/announcement-list/announcement-list' });
  }
});
