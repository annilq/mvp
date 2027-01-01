const api = require('../../utils/api');

Page({
  data: {
    contactName: '', contactPhone: '', contactWechat: '', venueIntent: '',
    error: '', submitting: false, submitted: false
  },

  onPullDownRefresh() { wx.stopPullDownRefresh(); },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  onSubmit() {
    const d = this.data;
    if (d.submitting) return;
    const contactName = d.contactName.trim();
    const contactPhone = d.contactPhone.trim();
    const contactWechat = d.contactWechat.trim();
    const venueIntent = d.venueIntent.trim();
    if (!contactName) { this.setData({ error: '请填写联系人' }); return; }
    if (!contactPhone && !contactWechat) { this.setData({ error: '请填写联系电话或微信号' }); return; }
    if (contactPhone && !/^\d{11}$/.test(contactPhone)) { this.setData({ error: '请填写 11 位联系电话' }); return; }
    this.setData({ submitting: true, error: '' });
    wx.showLoading({ title: '提交中', mask: true });
    return api.call('applyVenueOperator', { contactName, contactPhone, contactWechat, venueIntent })
      .then(() => {
        wx.hideLoading();
        this.setData({ submitting: false, submitted: true });
        wx.showToast({ title: '申请已提交', icon: 'none' });
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ submitting: false, error: e.message });
      });
  },

  onBack() { wx.navigateBack(); },

  onRetry() {
    if (this.data.submitting) return;
    this.setData({ error: '' });
    return this.onSubmit();
  }
});
