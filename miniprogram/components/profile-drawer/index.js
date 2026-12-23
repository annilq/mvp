const api = require('../../utils/api');

Component({
  properties: {
    show: { type: Boolean, value: false },
    nickName: { type: String, value: '' },
    avatarUrl: { type: String, value: '' }
  },
  data: { editingName: '', editingAvatar: '' },
  observers: {
    'show, nickName, avatarUrl': function (show, nickName, avatarUrl) {
      if (show) this.setData({ editingName: nickName || '', editingAvatar: avatarUrl || '' });
    }
  },
  methods: {
    onClose() { this.triggerEvent('close'); },
    onChooseAvatar(e) {
      const path = e.detail.avatarUrl;
      if (!path) return;
      wx.showLoading({ title: '读取中' });
      wx.getFileSystemManager().readFile({
        filePath: path,
        encoding: 'base64',
        success: res => {
          wx.hideLoading();
          this.setData({ editingAvatar: 'data:image/png;base64,' + res.data });
        },
        fail: () => {
          wx.hideLoading();
          wx.showToast({ title: '读取头像失败', icon: 'none' });
        }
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
