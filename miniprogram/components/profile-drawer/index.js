const api = require('../../utils/api');

Component({
  properties: {
    show: { type: Boolean, value: false },
    nickName: { type: String, value: '' },
    avatarUrl: { type: String, value: '' },
    profileStats: { type: Object, value: {} },
    stats: { type: Object, value: {} },
    isOperator: { type: Boolean, value: false },
    isVenueOperator: { type: Boolean, value: false }
  },
  data: { editingName: '', nameDirty: false },
  observers: {
    'show, nickName': function (show, nickName) {
      if (show) this.setData({ editingName: nickName || '', nameDirty: false });
    }
  },
  methods: {
    onClose() { this.triggerEvent('close'); },
    onViewAll() { this.triggerEvent('viewall'); },
    onFeedback() { this.triggerEvent('feedback'); },
    onPrivacy() { wx.navigateTo({ url: '/pages/privacy/privacy' }); },
    onViewFeedback() { this.triggerEvent('viewfeedback'); },
    onAdminHome() { this.triggerEvent('adminhome'); },
    onVenueApply() { this.triggerEvent('venueapply'); },
    onMyVenues() { this.triggerEvent('myvenues'); },
    onMyReservations() { wx.navigateTo({ url: '/pages/reservation-list/reservation-list' }); },
    onChooseAvatar(e) {
      const path = e.detail.avatarUrl;
      if (!path) return;
      wx.showLoading({ title: '上传中', mask: true });
      const ext = path.split('.').pop() || 'png';
      wx.cloud.uploadFile({
        cloudPath: 'avatars/' + getApp().globalData.openid + '-' + Date.now() + '.' + ext,
        filePath: path
      }).catch(() => { throw new Error('上传头像失败'); })
        .then(r => {
        return api.call('updateProfile', { avatarUrl: r.fileID });
      }).then(r => {
        wx.hideLoading();
        this.triggerEvent('saved', { player: r.player });
      }).catch(e => {
        wx.hideLoading();
        wx.showToast({ title: e.message, icon: 'none' });
      });
    },
    onNicknameInput(e) {
      const editingName = e.detail.value;
      this.setData({ editingName, nameDirty: editingName.trim() !== (this.data.nickName || '') });
    },
    onSave() {
      const nickName = this.data.editingName.trim();
      if (!nickName) {
        wx.showToast({ title: '请填写昵称', icon: 'none' });
        return;
      }
      wx.showLoading({ title: '保存中', mask: true });
      api.call('updateProfile', { nickName })
        .then(r => {
          wx.hideLoading();
          this.setData({ nameDirty: false });
          this.triggerEvent('saved', { player: r.player });
          this.onClose();
        })
        .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
    }
  }
});
