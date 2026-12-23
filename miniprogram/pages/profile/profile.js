const api = require('../../utils/api');

Page({
  data: { nickName: '', avatarUrl: '', saved: false },

  onLoad() {
    wx.cloud.callFunction({ name: 'login' }).then(res => {
      const p = res.result && res.result.player;
      if (p) this.setData({ nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' });
    }).catch(() => {});
  },

  onChooseAvatar(e) {
    const path = e.detail.avatarUrl;
    if (!path) return;
    wx.showLoading({ title: '上传中' });
    const ext = path.split('.').pop() || 'png';
    wx.cloud.uploadFile({
      cloudPath: 'avatars/' + getApp().globalData.openid + '-' + Date.now() + '.' + ext,
      filePath: path
    }).then(r => {
      wx.hideLoading();
      this.setData({ avatarUrl: r.fileID, saved: false });
    }).catch(() => {
      wx.hideLoading();
      wx.showToast({ title: '头像上传失败', icon: 'none' });
    });
  },

  onNicknameInput(e) {
    this.setData({ nickName: e.detail.value, saved: false });
  },

  onSave() {
    if (!this.data.nickName.trim()) {
      wx.showToast({ title: '请填写昵称', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '保存中' });
    api.call('updateProfile', { nickName: this.data.nickName, avatarUrl: this.data.avatarUrl })
      .then(() => {
        wx.hideLoading();
        this.setData({ saved: true });
        wx.showToast({ title: '已保存' });
      })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  }
});
