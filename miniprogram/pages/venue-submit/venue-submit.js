const api = require('../../utils/api');

const PHOTO_PREFIX = 'avatars/venues/';

function formatDistanceText(meters) {
  if (typeof meters !== 'number') return '距离未知';
  return meters < 1000 ? Math.round(meters) + ' m' : (Math.round(meters / 100) / 10) + ' km';
}

function toCoord(value) {
  if (value === '' || value === null || value === undefined) return NaN;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

Page({
  data: {
    name: '', photoId: '', photoUrl: '',
    locationAddress: '', locationName: '', latitude: '', longitude: '',
    hasCoords: false,
    isPaid: false, note: '',
    duplicateWarning: '', duplicates: [], truncated: false,
    error: '', submitting: false
  },

  uploads: [],

  onLoad() {
    this.uploads = [];
  },

  onUnload() {
    this.rollbackUploads();
  },

  rollbackUploads() {
    if (this.uploads && this.uploads.length) {
      wx.cloud.deleteFile({ fileList: this.uploads.slice() }).catch(() => {});
      this.uploads = [];
    }
  },

  commitUploads() {
    this.uploads = [];
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value, duplicateWarning: '' });
  },

  onPaidChange(e) {
    this.setData({ isPaid: !!e.detail.value });
  },

  onChooseLocation() {
    wx.chooseLocation({
      success: res => {
        this.setData({
          locationAddress: res.address || '',
          locationName: res.name || '',
          latitude: typeof res.latitude === 'number' ? res.latitude : '',
          longitude: typeof res.longitude === 'number' ? res.longitude : '',
          hasCoords: typeof res.latitude === 'number' && typeof res.longitude === 'number',
          duplicateWarning: ''
        });
      },
      fail: () => wx.showToast({ title: '未获取定位，请在地图上选择场馆位置', icon: 'none' })
    });
  },

  onChoosePhoto() {
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: res => {
        const path = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!path) return;
        const openid = (getApp().globalData || {}).openid || 'unknown';
        const ext = (String(path).split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '') || 'png';
        const cloudPath = PHOTO_PREFIX + openid + '-' + Date.now() + '-0.' + ext;
        const previous = this.data.photoId;
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({ cloudPath, filePath: path })
          .then(r => api.resolveAvatar(r.fileID).then(url => ({ fileID: r.fileID, url })))
          .then(r => {
            wx.hideLoading();
            if (previous && this.uploads.indexOf(previous) >= 0) {
              wx.cloud.deleteFile({ fileList: [previous] }).catch(() => {});
              this.uploads = this.uploads.filter(id => id !== previous);
            }
            this.uploads.push(r.fileID);
            this.setData({ photoId: r.fileID, photoUrl: r.url, error: '' });
          })
          .catch(() => {
            wx.hideLoading();
            wx.showToast({ title: '图片上传失败，请稍后重试', icon: 'none' });
          });
      },
      fail: () => {}
    });
  },

  validate() {
    const d = this.data;
    if (!d.name.trim()) return '请填写场馆名称';
    if (!d.photoId) return '请上传 1 张场馆照片';
    if (!d.locationAddress.trim()) return '请选择场馆位置';
    if (!Number.isFinite(toCoord(d.latitude)) || !Number.isFinite(toCoord(d.longitude))) {
      return '请在地图上选择场馆位置';
    }
    return '';
  },

  buildPayload() {
    const d = this.data;
    const location = {
      address: d.locationAddress.trim(),
      latitude: toCoord(d.latitude),
      longitude: toCoord(d.longitude)
    };
    if (d.locationName.trim()) location.name = d.locationName.trim();
    const payload = {
      name: d.name.trim(),
      photoIds: d.photoId ? [d.photoId] : [],
      location,
      isPaid: !!d.isPaid
    };
    if (d.note.trim()) payload.note = d.note.trim();
    return payload;
  },

  showDuplicates(duplicates, truncated) {
    const rows = (duplicates || []).map(d => Object.assign({}, d, {
      distanceText: formatDistanceText(d.distanceM)
    }));
    this.setData({
      duplicates: rows,
      truncated: !!truncated,
      duplicateWarning: rows.length
        ? '发现名称或位置相近的场馆。确认不是同一家后，仍可提交，由运营人员核对。'
        : ''
    });
  },

  onPrecheck() {
    const error = this.validate();
    if (error) { wx.showToast({ title: error, icon: 'none' }); return; }
    const payload = this.buildPayload();
    this.setData({ error: '', duplicateWarning: '', duplicates: [], truncated: false });
    wx.showLoading({ title: '检查中', mask: true });
    return api.call('checkVenueDuplicate', {
      name: payload.name, location: payload.location
    }).then(r => {
      wx.hideLoading();
      this.showDuplicates(r.duplicates || [], r.truncated);
      if (!(r.duplicates || []).length) wx.showToast({ title: '未发现名称或位置相近的场馆', icon: 'none' });
    }).catch(err => {
      wx.hideLoading();
      if (err.code === 'DUPLICATE_VENUE') this.showDuplicates(err.duplicates, err.truncated);
      else this.setData({ error: err.message });
    });
  },

  onSubmit() {
    const error = this.validate();
    if (error) { this.setData({ error }); return; }
    const payload = this.buildPayload();
    this.setData({ submitting: true, error: '' });
    wx.showLoading({ title: '提交中', mask: true });
    return api.call('submitVenue', payload)
      .then(() => {
        wx.hideLoading();
        this.commitUploads();
        wx.showModal({
          title: '已提交审核',
          content: '场馆提交成功。运营人员会尽快审核，审核通过后才会出现在场馆列表中。',
          showCancel: false,
          confirmText: '知道了',
          success: () => wx.navigateBack()
        });
      })
      .catch(err => {
        wx.hideLoading();
        this.rollbackUploads();
        this.setData({ photoId: '', photoUrl: '', submitting: false, error: err.message });
        if (err.code === 'DUPLICATE_VENUE') this.showDuplicates(err.duplicates, err.truncated);
      });
  },

  onRetry() {
    this.setData({ error: '' });
    return this.onSubmit();
  }
});
