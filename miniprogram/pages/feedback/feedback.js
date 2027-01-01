const api = require('../../utils/api');

Page({
  data: { content: '', wechatId: '', imagePaths: [], submitting: false },

  onContentInput(e) { this.setData({ content: e.detail.value }); },
  onWechatIdInput(e) { this.setData({ wechatId: e.detail.value }); },

  onAddImage() {
    if (this.data.submitting) return;
    const remaining = 3 - this.data.imagePaths.length;
    if (remaining <= 0) return;
    wx.chooseMedia({
      count: remaining,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: res => {
        const paths = (res.tempFiles || []).map(f => f.tempFilePath).filter(Boolean);
        if (paths.length) this.setData({ imagePaths: this.data.imagePaths.concat(paths).slice(0, 3) });
      }
    });
  },

  onRemoveImage(e) {
    if (this.data.submitting) return;
    const i = Number(e.currentTarget.dataset.index);
    const imagePaths = this.data.imagePaths.slice();
    imagePaths.splice(i, 1);
    this.setData({ imagePaths });
  },
  onPreviewImage(e) {
    const { urls, current } = e.currentTarget.dataset;
    wx.previewImage({ urls: urls || [], current: current || '' });
  },

  onSubmit() {
    if (this.data.submitting) return;
    const content = String(this.data.content || '').trim();
    if (!this.data.content.trim()) {
      wx.showToast({ title: '请填写反馈内容', icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中', mask: true });
    Promise.resolve().then(() => api.submitFeedback({
      content: this.data.content,
      wechatId: this.data.wechatId,
      imagePaths: this.data.imagePaths
    })).then(() => {
      wx.hideLoading();
      wx.showToast({ title: '反馈已提交', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    }).catch(e => {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: e.message, icon: 'none' });
    });
  }
});
