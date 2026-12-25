const api = require('../../utils/api');

Page({
  data: { feedbacks: [], loading: true, error: '', truncated: false },

  onLoad() { this.load(); },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true, error: '' });
    return api.call('listFeedbacks').then(r => {
      const docs = r.feedbacks || [];
      const fileIDs = [];
      docs.forEach(d => (Array.isArray(d.attachment) ? d.attachment : []).forEach(f => {
        if (fileIDs.indexOf(f) < 0) fileIDs.push(f);
      }));
      return api.resolveAvatars(fileIDs).then(map => {
        const feedbacks = docs.map(d => {
          const attachmentFileIDs = Array.isArray(d.attachment) ? d.attachment : [];
          return {
            _id: d._id,
            content: d.content,
            wechatId: d.wechatId,
            createdAtText: new Date(d.createdAt.$date || d.createdAt).toLocaleString('zh-CN'),
            attachmentUrls: attachmentFileIDs.map(f => map[f] || f)
          };
        });
        this.setData({ feedbacks, loading: false, error: '', truncated: !!r.truncated });
      });
    }).catch(e => {
      this.setData({ loading: false, error: e.message });
    });
  },

  onPreviewImage(e) {
    const { urls, current } = e.currentTarget.dataset;
    wx.previewImage({ urls: urls || [], current: current || '' });
  }
});
