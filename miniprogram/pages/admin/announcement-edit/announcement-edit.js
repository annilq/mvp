const api = require('../../../utils/api');

const STATUS_OPTIONS = [
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
  { value: 'offline', label: '已下架' }
];

Page({
  data: {
    announcementId: '', ready: false, submitting: false, error: '',
    title: '', content: '', pinned: false, status: 'draft', statusIndex: 0,
    statusLabels: STATUS_OPTIONS.map(o => o.label)
  },

  onLoad(options) {
    this.announcementId = options && options.id ? options.id : '';
    if (this.announcementId) {
      wx.setNavigationBarTitle({ title: '编辑公告' });
      this.load();
    } else {
      this.setData({ ready: true });
    }
  },

  load() {
    this.setData({ error: '' });
    return api.call('listAnnouncements', { status: 'all' }).then(r => {
      const found = (r.announcements || []).find(a => a._id === this.announcementId);
      if (!found) {
        this.setData({ ready: false, error: '公告不存在或已下架' });
        return;
      }
      const idx = Math.max(0, STATUS_OPTIONS.findIndex(o => o.value === found.status));
      this.setData({
        ready: true, title: found.title, content: found.content,
        pinned: !!found.pinned, status: found.status, statusIndex: idx
      });
    }).catch(e => {
      this.setData({ ready: false, error: e.message });
    });
  },

  onTitleInput(e) { this.setData({ title: e.detail.value }); },
  onContentInput(e) { this.setData({ content: e.detail.value }); },
  onPinned(e) { this.setData({ pinned: !!e.detail.value }); },
  onStatus(e) {
    const idx = Number(e.detail.value);
    this.setData({ statusIndex: idx, status: STATUS_OPTIONS[idx].value });
  },

  onSubmit() {
    if (this.data.submitting) return;
    if (!this.data.ready) return;
    const title = this.data.title.trim();
    const content = this.data.content.trim();
    if (!title || !content) {
      wx.showToast({ title: '请填写标题和正文', icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    wx.showLoading({ title: '保存中', mask: true });
    const payload = {
      title, content, pinned: this.data.pinned, status: this.data.status
    };
    const action = this.announcementId ? 'updateAnnouncement' : 'createAnnouncement';
    if (this.announcementId) payload.announcementId = this.announcementId;
    return api.call(action, payload).then(() => {
      wx.hideLoading();
      wx.showToast({ title: this.announcementId ? '公告已保存' : '公告已创建', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    }).catch(e => {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: e.message, icon: 'none' });
    });
  }
});
