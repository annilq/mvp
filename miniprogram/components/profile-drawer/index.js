const api = require('../../utils/api');

Component({
  properties: {
    show: { type: Boolean, value: false },
    nickName: { type: String, value: '' },
    avatarUrl: { type: String, value: '' },
    profileStats: { type: Object, value: {} }
  },
  data: { editingName: '', editingAvatar: '' },
  observers: {
    'show, nickName, avatarUrl': function (show, nickName, avatarUrl) {
      if (show) this.setData({ editingName: nickName || '', editingAvatar: avatarUrl || '' });
    }
  },
  methods: {
    onClose() { this.triggerEvent('close'); },
    onViewAll() { this.triggerEvent('viewall'); },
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
        this.setData({ editingAvatar: r.fileID });
      }).catch(() => {
        wx.hideLoading();
        wx.showToast({ title: '上传头像失败', icon: 'none' });
      });
    },
    onNicknameInput(e) { this.setData({ editingName: e.detail.value }); },
    onSave() {
      if (!this.data.editingName.trim()) {
        wx.showToast({ title: '请填写昵称', icon: 'none' });
        return;
      }
      wx.showLoading({ title: '保存中' });
      api.call('updateProfile', { nickName: this.data.editingName, avatarUrl: this.data.editingAvatar })
        .then(r => {
          wx.hideLoading();
          this.triggerEvent('saved', { player: r.player });
          this.onClose();
        })
        .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
    }
  }
});
