const api = require('../../utils/api');
const regionUtil = require('../../utils/regions');

const PHOTO_PREFIX = 'avatars/venues/';

function formatDistanceText(meters) {
  if (typeof meters !== 'number') return '距离未知';
  return meters < 1000 ? Math.round(meters) + ' m' : (Math.round(meters / 100) / 10) + ' km';
}

Page({
  data: {
    name: '', photoId: '', photoUrl: '',
    locationAddress: '', locationName: '', latitude: '', longitude: '',
    province: '', city: '', district: '',
    provinceCode: '', cityCode: '', districtCode: '',
    provinceOptions: [], cityOptions: [], districtOptions: [],
    provinceIndex: 0, cityIndex: 0, districtIndex: 0,
    regionError: '', isPaid: false, note: '',
    duplicateWarning: '', duplicates: [], truncated: false,
    error: '', submitting: false
  },

  uploads: [],
  regionTree: [],

  onLoad() {
    this.uploads = [];
    this.loadRegions();
  },

  loadRegions() {
    return regionUtil.loadTree().then(tree => {
      this.regionTree = tree || [];
      this.refreshRegionOptions();
    }).catch(() => this.setData({ regionError: '省市区配置加载失败，请重试' }));
  },

  onRetryRegions() {
    this.setData({ regionError: '' });
    return regionUtil.loadTree(true).then(tree => {
      this.regionTree = tree || [];
      this.refreshRegionOptions();
    }).catch(() => this.setData({ regionError: '省市区配置加载失败，请重试' }));
  },

  refreshRegionOptions() {
    const opts = regionUtil.optionsAt(this.regionTree, this.data.provinceCode, this.data.cityCode);
    const pick = (list, code) => (code ? list.findIndex(x => x.code === code) : -1);
    const province = opts.provinces[pick(opts.provinces, this.data.provinceCode)];
    const city = opts.cities[pick(opts.cities, this.data.cityCode)];
    const district = opts.districts[pick(opts.districts, this.data.districtCode)];
    this.setData({
      provinceOptions: opts.provinces,
      cityOptions: opts.cities,
      districtOptions: opts.districts,
      provinceIndex: Math.max(0, pick(opts.provinces, this.data.provinceCode)),
      cityIndex: Math.max(0, pick(opts.cities, this.data.cityCode)),
      districtIndex: Math.max(0, pick(opts.districts, this.data.districtCode)),
      province: province ? province.name : '',
      city: city ? city.name : '',
      district: district ? district.name : ''
    });
  },

  onRegionChange(e) {
    const level = e.currentTarget.dataset.level;
    const idx = Number(e.detail.value);
    const list = level === 'province' ? this.data.provinceOptions
      : level === 'city' ? this.data.cityOptions : this.data.districtOptions;
    const picked = list[idx] || null;
    const next = {
      provinceCode: this.data.provinceCode,
      cityCode: this.data.cityCode,
      districtCode: this.data.districtCode
    };
    if (level === 'province') {
      next.provinceCode = picked ? picked.code : '';
      next.cityCode = '';
      next.districtCode = '';
    } else if (level === 'city') {
      next.cityCode = picked ? picked.code : '';
      next.districtCode = '';
    } else {
      next.districtCode = picked ? picked.code : '';
    }
    this.setData(next, () => this.refreshRegionOptions());
    this.setData({ duplicateWarning: '' });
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
    if (field === 'locationAddress') {
      const matched = regionUtil.selectFromAddress(this.regionTree, e.detail.value);
      if (matched) {
        this.setData({
          provinceCode: matched.provinceCode,
          cityCode: matched.cityCode,
          districtCode: matched.districtCode
        }, () => this.refreshRegionOptions());
      }
    }
  },

  onPaidChange(e) {
    this.setData({ isPaid: !!e.detail.value });
  },

  onChooseLocation() {
    wx.chooseLocation({
      success: res => {
        const matched = regionUtil.selectFromAddress(this.regionTree, res.address || '');
        this.setData({
          locationAddress: res.address || '',
          locationName: res.name || '',
          latitude: typeof res.latitude === 'number' ? res.latitude : '',
          longitude: typeof res.longitude === 'number' ? res.longitude : ''
        });
        if (matched) {
          this.setData({
            provinceCode: matched.provinceCode,
            cityCode: matched.cityCode,
            districtCode: matched.districtCode
          }, () => this.refreshRegionOptions());
        }
      },
      fail: () => wx.showToast({ title: '未获取定位，可手工填写地址', icon: 'none' })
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
    if (!d.locationAddress.trim()) return '请选择位置或填写地址';
    if (!d.provinceCode || !d.cityCode || !d.districtCode) return '请选择省市区';
    if ((d.latitude === '') !== (d.longitude === '')) return '位置坐标不完整，请重新选择';
    return '';
  },

  buildPayload() {
    const d = this.data;
    const location = { address: d.locationAddress.trim() };
    if (d.locationName.trim()) location.name = d.locationName.trim();
    if (d.latitude !== '' && d.longitude !== '') {
      location.latitude = Number(d.latitude);
      location.longitude = Number(d.longitude);
    }
    const payload = {
      name: d.name.trim(),
      photoIds: d.photoId ? [d.photoId] : [],
      location,
      region: {
        province: d.province,
        city: d.city,
        district: d.district,
        provinceCode: d.provinceCode,
        cityCode: d.cityCode,
        districtCode: d.districtCode
      },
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
        ? '发现疑似重复场馆，请核对后再提交；若确为新场馆，可等待运营人员人工核对。'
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
      name: payload.name, location: payload.location, region: payload.region
    }).then(r => {
      wx.hideLoading();
      this.showDuplicates(r.duplicates || [], r.truncated);
      if (!(r.duplicates || []).length) wx.showToast({ title: '未发现疑似重复场馆', icon: 'none' });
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
        wx.showToast({ title: '已提交，等待审核', icon: 'none' });
        wx.navigateBack();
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
