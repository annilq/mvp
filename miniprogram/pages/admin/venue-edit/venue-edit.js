const api = require('../../../utils/api');
const regionUtil = require('../../../utils/regions');

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const STYLE_OPTIONS = [
  { value: 'number', label: '数字 1、2、3、4', defaultName: '1号场' },
  { value: 'letter', label: '字母 A、B、C、D', defaultName: 'A场' }
];
const STATUS_TEXT = { pending: '待审核', active: '已上线', disabled: '已停用' };
const PHOTO_PREFIX = 'avatars/venues/';
const LAYOUT_PREFIX = 'avatars/venue-layout/';
const PENDING_LABELS = {
  photoIds: '场馆照片', layoutPhotoId: '入口视角示意图', operatorContact: '运营者联系人',
  contactPhone: '联系电话', contactWechat: '联系微信', description: '场馆介绍',
  notices: '注意事项', entranceNote: '入口视角说明', location: '位置与坐标'
};

function pendingFieldText(value, key) {
  if (key === 'photoIds') return (Array.isArray(value) ? value.length : 0) + ' 张';
  if (key === 'layoutPhotoId') return value ? '有' : '无';
  if (key === 'location') return (value && value.address) || '未填写';
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return '未填写';
  return Array.from(s).length > 60 ? Array.from(s).slice(0, 60).join('') + '…' : s;
}

function dayFlags(weekdays) {
  const list = Array.isArray(weekdays) ? weekdays : [];
  return DAY_LABELS.map((_, i) => list.indexOf(i + 1) >= 0);
}

function normalizeRule(rule) {
  const weekdays = [];
  (rule.dayFlags || []).forEach((on, i) => { if (on) weekdays.push(i + 1); });
  return { weekdays, start: rule.start, end: rule.end, dayFlags: dayFlags(weekdays) };
}

function defaultRules() {
  const weekdays = [1, 2, 3, 4, 5];
  return [{ weekdays, start: '08:00', end: '22:00', dayFlags: dayFlags(weekdays) }];
}

Page({
  data: {
    ready: false, error: '', submitting: '', venueId: '', status: '', statusText: '', reviewReason: '',
    name: '', operatorContact: '', contactPhone: '', contactWechat: '',
    photoIds: [], photoUrls: [], layoutPhotoId: '', layoutPhotoUrl: '',
    locationAddress: '', locationName: '', latitude: '', longitude: '',
    province: '', city: '', district: '',
    provinceCode: '', cityCode: '', districtCode: '',
    provinceOptions: [], cityOptions: [], districtOptions: [],
    provinceIndex: 0, cityIndex: 0, districtIndex: 0,
    regionError: '', isPaid: false,
    openRules: defaultRules(), dayLabels: DAY_LABELS, closedDatesText: '',
    description: '', notices: '', priceHint: '', bookingNote: '', parkingNote: '', entranceNote: '',
    courtLabelStyle: 'number', styleIndex: 0, styleLabels: STYLE_OPTIONS.map(o => o.label),
    firstCourtPhysicalLabel: '',
    isOperator: false, hasPendingUpdate: false, pendingDiffs: [],
    pendingRejectOpen: false, pendingRejectReason: ''
  },

  regionTree: [],

  onLoad(options) {
    this.venueId = options && options.id ? options.id : '';
    this.sessionUploads = [];
    this.committedPhotoIds = [];
    this.committedLayoutPhotoId = '';
    this.setData({ venueId: this.venueId });
    this.loadRegions();
    if (this.venueId) {
      wx.setNavigationBarTitle({ title: '编辑场馆资料' });
      this.load();
    } else {
      this.setData({ ready: true });
    }
  },

  loadRegions(force) {
    return regionUtil.loadTree(force).then(tree => {
      this.regionTree = tree || [];
      this.refreshRegionOptions();
      if (!this.regionTree.length) this.setData({ regionError: '省市区配置加载失败，请重试' });
    }).catch(() => this.setData({ regionError: '省市区配置加载失败，请重试' }));
  },

  onRetryRegions() {
    this.setData({ regionError: '' });
    return this.loadRegions(true);
  },

  refreshRegionOptions() {
    const opts = regionUtil.optionsAt(this.regionTree, this.data.provinceCode, this.data.cityCode);
    const indexOf = (list, code) => (code ? list.findIndex(x => x.code === code) : -1);
    const province = opts.provinces[indexOf(opts.provinces, this.data.provinceCode)];
    const city = opts.cities[indexOf(opts.cities, this.data.cityCode)];
    const district = opts.districts[indexOf(opts.districts, this.data.districtCode)];
    this.setData({
      provinceOptions: opts.provinces,
      cityOptions: opts.cities,
      districtOptions: opts.districts,
      provinceIndex: Math.max(0, indexOf(opts.provinces, this.data.provinceCode)),
      cityIndex: Math.max(0, indexOf(opts.cities, this.data.cityCode)),
      districtIndex: Math.max(0, indexOf(opts.districts, this.data.districtCode)),
      province: province ? province.name : '',
      city: city ? city.name : '',
      district: district ? district.name : ''
    });
  },

  onRegionChange(e) {
    const level = e.currentTarget.dataset.level;
    const idx = Number(e.detail.value);
    const options = level === 'province' ? this.data.provinceOptions
      : level === 'city' ? this.data.cityOptions : this.data.districtOptions;
    const picked = options[idx] || null;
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
  },

  onUnload() {
    if (this.sessionUploads && this.sessionUploads.length) {
      wx.cloud.deleteFile({ fileList: this.sessionUploads }).catch(() => {});
      this.sessionUploads = [];
    }
  },

  load() {
    this.setData({ error: '' });
    return Promise.all([
      api.call('listVenues', { review: true }),
      api.call('getDashboard').catch(() => null)
    ]).then(([r, dash]) => {
      const found = (r.venues || []).find(v => v._id === this.venueId);
      if (!found) {
        this.setData({ ready: false, error: '场馆不存在或无权编辑' });
        return;
      }
      const loc = found.location || {};
      const region = found.region || {};
      const photoIds = Array.isArray(found.photoIds) ? found.photoIds : [];
      const layoutPhotoId = found.layoutPhotoId || '';
      const openRules = Array.isArray(found.openRules) && found.openRules.length
        ? found.openRules.map(rule => Object.assign({ dayFlags: dayFlags(rule.weekdays) }, rule)) : defaultRules();
      const canonical = region.provinceCode && region.cityCode && region.districtCode
        ? regionUtil.namesByCodes(this.regionTree, region)
        : regionUtil.codesByNames(this.regionTree, region);
      const pendingUpdate = found.status === 'active' ? (found.pendingUpdate || {}) : {};
      const pendingDiffs = Object.keys(pendingUpdate).map(key => ({
        key, label: PENDING_LABELS[key] || key,
        oldText: pendingFieldText(found[key], key),
        newText: pendingFieldText(pendingUpdate[key], key)
      }));
      this.committedPhotoIds = photoIds.slice();
      this.committedLayoutPhotoId = layoutPhotoId;
      this.setData({
        ready: true, status: found.status || '', statusText: STATUS_TEXT[found.status] || '待审核',
        reviewReason: found.reviewReason || '',
        name: found.name || '', operatorContact: found.operatorContact || '',
        contactPhone: found.contactPhone || '', contactWechat: found.contactWechat || '',
        photoIds, photoUrls: photoIds.slice(), layoutPhotoId, layoutPhotoUrl: layoutPhotoId,
        locationAddress: loc.address || '', locationName: loc.name || '',
        latitude: loc.latitude === undefined || loc.latitude === null ? '' : loc.latitude,
        longitude: loc.longitude === undefined || loc.longitude === null ? '' : loc.longitude,
        province: canonical ? canonical.province : '',
        city: canonical ? canonical.city : '',
        district: canonical ? canonical.district : '',
        provinceCode: canonical ? canonical.provinceCode : '',
        cityCode: canonical ? canonical.cityCode : '',
        districtCode: canonical ? canonical.districtCode : '',
        isPaid: !!found.isPaid, openRules,
        closedDatesText: Array.isArray(found.closedDates) ? found.closedDates.join(',') : '',
        description: found.description || '', notices: found.notices || '', priceHint: found.priceHint || '',
        bookingNote: found.bookingNote || '', parkingNote: found.parkingNote || '',
        entranceNote: found.entranceNote || '',
        courtLabelStyle: found.courtLabelStyle || 'number',
        styleIndex: found.courtLabelStyle === 'letter' ? 1 : 0,
        isOperator: !!(dash && dash.capabilities && dash.capabilities.isOperator),
        hasPendingUpdate: pendingDiffs.length > 0, pendingDiffs
      });
      this.refreshRegionOptions();
      return this.resolvePhotos();
    }).catch(e => {
      this.setData({ ready: false, error: e.message });
    });
  },

  resolvePhotos() {
    const urls = this.data.photoIds.concat(this.data.layoutPhotoId ? [this.data.layoutPhotoId] : []);
    return api.resolveAvatars(urls).then(map => {
      this.setData({
        photoUrls: this.data.photoIds.map(id => map[id] || id),
        layoutPhotoUrl: this.data.layoutPhotoId ? (map[this.data.layoutPhotoId] || this.data.layoutPhotoId) : ''
      });
    });
  },

  onFieldInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  onStyleChange(e) {
    this.setData({ styleIndex: Number(e.detail.value), courtLabelStyle: STYLE_OPTIONS[Number(e.detail.value)].value });
  },

  onPaidChange(e) { this.setData({ isPaid: !!e.detail.value }); },

  onToggleDay(e) {
    const { rule, day } = e.currentTarget.dataset;
    const idx = Number(rule), dayNum = Number(day);
    const rules = this.data.openRules.map((r, i) => {
      if (i !== idx) return r;
      const flags = r.dayFlags.slice();
      flags[dayNum - 1] = !flags[dayNum - 1];
      return Object.assign({}, r, { dayFlags: flags });
    });
    this.setData({ openRules: rules });
  },

  onRuleTime(e) {
    const { rule, part } = e.currentTarget.dataset;
    const idx = Number(rule);
    const rules = this.data.openRules.map((r, i) => i === idx ? Object.assign({}, r, { [part]: e.detail.value }) : r);
    this.setData({ openRules: rules });
  },

  onAddRule() {
    if (this.data.openRules.length >= 7) { wx.showToast({ title: '最多 7 条时段', icon: 'none' }); return; }
    this.setData({ openRules: this.data.openRules.concat([{ dayFlags: dayFlags([]), start: '08:00', end: '22:00' }]) });
  },

  onDeleteRule(e) {
    const idx = Number(e.currentTarget.dataset.rule);
    if (this.data.openRules.length <= 1) { wx.showToast({ title: '至少保留一条时段', icon: 'none' }); return; }
    this.setData({ openRules: this.data.openRules.filter((_, i) => i !== idx) });
  },

  onChooseLocation() {
    wx.chooseLocation({
      success: res => {
        this.setData({
          locationAddress: res.address || '', locationName: res.name || '',
          latitude: typeof res.latitude === 'number' ? res.latitude : '',
          longitude: typeof res.longitude === 'number' ? res.longitude : ''
        });
      },
      fail: () => {
        wx.showToast({ title: '未获取定位，可手工填写地址', icon: 'none' });
      }
    });
  },

  uploadOne(filePath, prefix, index) {
    const openid = (getApp().globalData || {}).openid || 'unknown';
    const ext = (String(filePath).split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '') || 'png';
    const cloudPath = prefix + openid + '-' + Date.now() + '-' + index + '.' + ext;
    return wx.cloud.uploadFile({ cloudPath, filePath }).then(r => {
      this.sessionUploads.push(r.fileID);
      return r.fileID;
    }).catch(() => { throw new Error('图片上传失败，请稍后重试'); });
  },

  onChoosePhotos() {
    const remain = 5 - this.data.photoIds.length;
    if (remain <= 0) return;
    wx.chooseMedia({
      count: remain, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: res => {
        const files = (res.tempFiles || []).map(f => f.tempFilePath);
        if (!files.length) return;
        wx.showLoading({ title: '上传中', mask: true });
        const uploaded = [];
        files.reduce((chain, path, i) => chain.then(() => this.uploadOne(path, PHOTO_PREFIX, i)
          .then(id => uploaded.push(id))), Promise.resolve())
          .then(() => {
            wx.hideLoading();
            this.setData({ photoIds: this.data.photoIds.concat(uploaded) });
            return this.resolvePhotos();
          })
          .catch(err => {
            wx.hideLoading();
            this.rollbackUploads();
            wx.showToast({ title: err.message, icon: 'none' });
          });
      },
      fail: () => {}
    });
  },

  onChooseLayout() {
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: res => {
        const path = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!path) return;
        wx.showLoading({ title: '上传中', mask: true });
        this.uploadOne(path, LAYOUT_PREFIX, 0).then(id => {
          wx.hideLoading();
          this.setData({ layoutPhotoId: id });
          return this.resolvePhotos();
        }).catch(err => {
          wx.hideLoading();
          this.rollbackUploads();
          wx.showToast({ title: err.message, icon: 'none' });
        });
      },
      fail: () => {}
    });
  },

  onDeletePhoto(e) {
    const idx = Number(e.currentTarget.dataset.index);
    this.setData({
      photoIds: this.data.photoIds.filter((_, i) => i !== idx),
      photoUrls: this.data.photoUrls.filter((_, i) => i !== idx)
    });
  },

  onDeleteLayout() {
    this.setData({ layoutPhotoId: '', layoutPhotoUrl: '' });
  },

  onPreviewPhoto(e) {
    wx.previewImage({ current: this.data.photoUrls[Number(e.currentTarget.dataset.index)], urls: this.data.photoUrls });
  },

  onPreviewLayout() {
    wx.previewImage({ current: this.data.layoutPhotoUrl, urls: [this.data.layoutPhotoUrl] });
  },

  rollbackUploads() {
    const uploaded = this.sessionUploads.slice();
    this.sessionUploads = [];
    if (uploaded.length) wx.cloud.deleteFile({ fileList: uploaded }).catch(() => {});
    const photoIds = this.data.photoIds.filter(id => uploaded.indexOf(id) < 0);
    const layoutPhotoId = uploaded.indexOf(this.data.layoutPhotoId) >= 0 ? '' : this.data.layoutPhotoId;
    this.setData({ photoIds, layoutPhotoId });
    this.resolvePhotos();
  },

  buildPayload() {
    const d = this.data;
    const name = d.name.trim();
    const operatorContact = d.operatorContact.trim();
    const contactPhone = d.contactPhone.trim();
    const contactWechat = d.contactWechat.trim();
    const locationAddress = d.locationAddress.trim();
    if (!name || !operatorContact || (!contactPhone && !contactWechat)) {
      throw new Error('请填写场馆名称、联系人以及电话或微信');
    }
    if (!d.photoIds.length) throw new Error('请上传 1 至 5 张场馆照片');
    if (!locationAddress) throw new Error('请填写场馆地址');
    if (!d.entranceNote.trim()) throw new Error('请填写入口视角说明');
    const rules = d.openRules.map(normalizeRule);
    if (!rules.length || rules.some(r => !r.weekdays.length || r.start >= r.end)) {
      throw new Error('请完整配置运营时间');
    }
    const location = { address: locationAddress };
    if (d.locationName.trim()) location.name = d.locationName.trim();
    if (d.latitude !== '' && d.longitude !== '') {
      location.latitude = Number(d.latitude);
      location.longitude = Number(d.longitude);
    }
    const closedDates = d.closedDatesText.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    const payload = {
      name, operatorContact, photoIds: d.photoIds, location,
      openRules: rules, closedDates, layoutPhotoId: d.layoutPhotoId,
      contactPhone, contactWechat, description: d.description.trim(),
      notices: d.notices.trim(), priceHint: d.priceHint.trim(),
      bookingNote: d.bookingNote.trim(), parkingNote: d.parkingNote.trim(),
      entranceNote: d.entranceNote.trim()
    };
    if (d.provinceCode && d.cityCode && d.districtCode) {
      payload.region = {
        province: d.province, city: d.city, district: d.district,
        provinceCode: d.provinceCode, cityCode: d.cityCode, districtCode: d.districtCode
      };
    }
    if (!this.venueId) {
      payload.courtLabelStyle = d.courtLabelStyle;
      if (d.firstCourtPhysicalLabel.trim()) payload.firstCourtPhysicalLabel = d.firstCourtPhysicalLabel.trim();
    }
    return payload;
  },

  onSubmit() {
    if (this.data.submitting) return;
    let payload;
    try { payload = this.buildPayload(); } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
      return;
    }
    if (!this.venueId) payload.isPaid = this.data.isPaid;
    else payload.venueId = this.venueId;
    this.setData({ submitting: true });
    wx.showLoading({ title: '保存中', mask: true });
    api.call(this.venueId ? 'updateVenue' : 'createVenue', payload)
      .then(() => {
        wx.hideLoading();
        this.sessionUploads = [];
        wx.showToast({ title: this.venueId ? '已保存' : '已提交待审核', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 800);
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ submitting: false });
        this.rollbackUploads();
        wx.showToast({ title: e.message, icon: 'none' });
      });
  },

  onResubmit() {
    if (this.data.submitting || !this.venueId) return;
    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中', mask: true });
    api.call('resubmitVenue', { venueId: this.venueId })
      .then(() => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: '已重新提交审核', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 800);
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: e.message, icon: 'none' });
      });
  },

  onApprovePending() {
    if (this.data.submitting || !this.venueId) return;
    this.setData({ submitting: true });
    wx.showLoading({ title: '审核中', mask: true });
    api.call('reviewVenue', { venueId: this.venueId, action: 'approve' })
      .then(() => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: '已合并新资料', icon: 'none' });
        return this.load();
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: e.message, icon: 'none' });
      });
  },

  onOpenPendingReject() { this.setData({ pendingRejectOpen: true, pendingRejectReason: '' }); },

  onPendingRejectReason(e) { this.setData({ pendingRejectReason: e.detail.value }); },

  onCancelPendingReject() { this.setData({ pendingRejectOpen: false, pendingRejectReason: '' }); },

  onConfirmPendingReject() {
    const reason = this.data.pendingRejectReason.trim();
    if (!reason) { wx.showToast({ title: '请填写拒绝原因', icon: 'none' }); return; }
    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中', mask: true });
    api.call('reviewVenue', { venueId: this.venueId, action: 'reject', reason })
      .then(() => {
        wx.hideLoading();
        this.setData({ submitting: false, pendingRejectOpen: false, pendingRejectReason: '' });
        wx.showToast({ title: '已拒绝变更', icon: 'none' });
        return this.load();
      })
      .catch(e => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: e.message, icon: 'none' });
      });
  }
});
