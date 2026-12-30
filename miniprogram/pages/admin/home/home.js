const api = require('../../../utils/api');
const regionUtil = require('../../../utils/regions');

const STATUS_TEXT = { draft: '草稿', published: '已发布', offline: '已下架' };
const VENUE_STATUS_TEXT = { pending: '待审核', active: '已上线', disabled: '已停用' };
const RESERVATION_STATUS_TEXT = {
  applied: '待确认', confirmed: '已确认', rejected: '已拒绝', expired: '已过期', cancelled: '已取消'
};
const VENUE_FIELD_LABELS = {
  photoIds: '场馆照片', layoutPhotoId: '入口视角示意图', operatorContact: '运营者联系人',
  contactPhone: '联系电话', contactWechat: '联系微信', description: '场馆介绍',
  notices: '注意事项', entranceNote: '入口视角说明', location: '位置与坐标'
};

function venueFieldText(value, key) {
  if (key === 'photoIds') return (Array.isArray(value) ? value.length : 0) + ' 张';
  if (key === 'layoutPhotoId') return value ? '有' : '无';
  if (key === 'location') return (value && value.address) || '未填写';
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return '未填写';
  return Array.from(s).length > 60 ? Array.from(s).slice(0, 60).join('') + '…' : s;
}

function formatAnnouncementDate(value) {
  if (!value) return '';
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN') : '';
}

function formatDate(raw) {
  const d = new Date(raw && raw.$date ? raw.$date : raw);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function shortOpenid(value) {
  return value ? '…' + String(value).slice(-8) : '未指派';
}

Page({
  data: {
    announcements: [], announcementLoading: true, announcementError: '', announcementTruncated: false,
    applications: [], applicationLoading: false, applicationError: '', applicationTruncated: false,
    rejectOpen: false, rejectOpenid: '', rejectAction: 'reject', rejectReason: '',
    grantOpen: false, grantOpenid: '', grantVenueIds: '',
    venues: [], venueLoading: false, venueError: '', venueTruncated: false,
    venueRejectOpen: false, venueRejectId: '', venueRejectName: '', venueRejectReason: '',
    transferVenues: [], activeOperators: [], transferOpen: false, transferVenueId: '',
    transferVenueName: '', transferTargets: [], transferTargetOpenid: '', transferTargetLabel: '',
    submittedVenues: [], regionTree: [], regionError: '',
    reservations: [], reservationLoading: false, reservationError: '', reservationTruncated: false,
    adminTab: 'venue'
  },

  onAdminTab(e) {
    this.setData({ adminTab: e.currentTarget.dataset.tab });
  },

  onShow() {
    this.loadRegions();
    this.load();
    this.loadApplications();
    this.loadVenues();
    this.loadReservations();
  },

  loadRegions() {
    return regionUtil.loadTree().then(tree => {
      this.setData({ regionTree: tree || [], regionError: '' });
      this.refreshSubmittedRegions();
    }).catch(() => this.setData({ regionError: '省市区配置加载失败' }));
  },

  onPullDownRefresh() {
    Promise.all([this.load(), this.loadApplications(), this.loadVenues(), this.loadReservations()])
      .then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  loadReservations() {
    this.setData({ reservationLoading: true, reservationError: '' });
    return api.call('listReservations', { scope: 'all' }).then(r => {
      const reservations = (r.reservations || []).map(item => Object.assign({}, item, {
        statusText: RESERVATION_STATUS_TEXT[item.status] || item.status,
        timeRange: item.start && item.end ? item.start + '-' + item.end : '',
        createdText: formatDate(item.createdAt)
      }));
      this.setData({
        reservations, reservationTruncated: !!r.truncated,
        reservationLoading: false, reservationError: ''
      });
    }).catch(e => this.setData({ reservationLoading: false, reservationError: e.message }));
  },

  onOpenFeedback() {
    wx.navigateTo({ url: '/pages/feedback-list/feedback-list' });
  },

  loadVenues() {
    this.setData({ venueLoading: true, venueError: '' });
    return api.call('listVenues', { review: true }).then(r => {
      const all = (r.venues || []).map(v => {
        const pendingUpdate = v.pendingUpdate || {};
        const diffs = Object.keys(pendingUpdate).map(key => ({
          key, label: VENUE_FIELD_LABELS[key] || key,
          oldText: venueFieldText(v[key], key),
          newText: venueFieldText(pendingUpdate[key], key)
        }));
        return Object.assign({}, v, {
          statusText: VENUE_STATUS_TEXT[v.status] || '待审核',
          createdText: formatDate(v.createdAt),
          hasPendingUpdate: diffs.length > 0,
          diffs,
          operatorText: shortOpenid(v.operatorOpenid)
        });
      });
      const venues = all.filter(v => v.status === 'pending' || v.hasPendingUpdate);
      const transferVenues = all.filter(v => v.status === 'active' || v.status === 'disabled');
      this.setData({ venues, transferVenues, venueTruncated: !!r.truncated, venueLoading: false });
      return this.buildSubmittedVenues(all);
    }).catch(e => {
      this.setData({ venueLoading: false, venueError: e.message });
    });
  },

  onCreateVenue() {
    wx.navigateTo({ url: '/pages/admin/venue-edit/venue-edit' });
  },

  onEditVenue(e) {
    wx.navigateTo({ url: '/pages/admin/venue-edit/venue-edit?id=' + e.currentTarget.dataset.id });
  },

  onApproveVenue(e) {
    wx.showLoading({ title: '审核中', mask: true });
    api.call('reviewVenue', { venueId: e.currentTarget.dataset.id, action: 'approve' })
      .then(() => { wx.hideLoading(); wx.showToast({ title: '已通过', icon: 'none' }); return this.loadVenues(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenVenueReject(e) {
    this.setData({
      venueRejectOpen: true, venueRejectId: e.currentTarget.dataset.id,
      venueRejectName: e.currentTarget.dataset.name || '', venueRejectReason: ''
    });
  },

  onVenueRejectReason(e) { this.setData({ venueRejectReason: e.detail.value }); },

  onCancelVenueReject() { this.setData({ venueRejectOpen: false, venueRejectReason: '' }); },

  onConfirmVenueReject() {
    const reason = this.data.venueRejectReason.trim();
    if (!reason) { wx.showToast({ title: '请填写拒绝原因', icon: 'none' }); return; }
    wx.showLoading({ title: '提交中', mask: true });
    api.call('reviewVenue', { venueId: this.data.venueRejectId, action: 'reject', reason })
      .then(() => {
        wx.hideLoading();
        this.setData({ venueRejectOpen: false, venueRejectReason: '' });
        wx.showToast({ title: '已拒绝', icon: 'none' });
        return this.loadVenues();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenTransfer(e) {
    const venueId = e.currentTarget.dataset.id;
    const venue = this.data.transferVenues.find(v => v._id === venueId);
    const targets = this.data.activeOperators
      .filter(o => o.openid !== (venue && venue.operatorOpenid));
    this.setData({
      transferOpen: true, transferVenueId: venueId,
      transferVenueName: venue ? venue.name : '',
      transferTargets: targets, transferTargetOpenid: targets.length ? targets[0].openid : '',
      transferTargetLabel: targets.length ? targets[0].label : ''
    });
  },

  onTransferTarget(e) {
    const target = this.data.transferTargets[Number(e.detail.value)];
    if (target) this.setData({ transferTargetOpenid: target.openid, transferTargetLabel: target.label });
  },

  onCancelTransfer() {
    this.setData({ transferOpen: false, transferTargetOpenid: '', transferTargetLabel: '' });
  },

  onConfirmTransfer() {
    if (!this.data.transferTargetOpenid) { wx.showToast({ title: '请选择接手人', icon: 'none' }); return; }
    wx.showLoading({ title: '转交中', mask: true });
    api.call('transferVenueOwner', {
      venueId: this.data.transferVenueId, newOperatorOpenid: this.data.transferTargetOpenid
    }).then(() => {
      wx.hideLoading();
      this.setData({ transferOpen: false, transferTargetOpenid: '', transferTargetLabel: '' });
      wx.showToast({ title: '已转交', icon: 'none' });
      return Promise.all([this.loadVenues(), this.loadApplications()]);
    }).catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onToggleVenueStatus(e) {
    const { id, status } = e.currentTarget.dataset;
    const next = status === 'active' ? 'disabled' : 'active';
    wx.showLoading({ title: '处理中', mask: true });
    api.call('setVenueStatus', { venueId: id, status: next })
      .then(() => { wx.hideLoading(); wx.showToast({ title: next === 'disabled' ? '已下架' : '已上线', icon: 'none' });
        return this.loadVenues(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  load() {
    this.setData({ announcementLoading: true, announcementError: '' });
    return api.call('listAnnouncements', { status: 'all' }).then(r => {
      const announcements = (r.announcements || []).map(a => ({
        _id: a._id,
        title: a.title,
        status: a.status,
        statusText: STATUS_TEXT[a.status] || '草稿',
        pinned: !!a.pinned,
        publishedAtText: formatAnnouncementDate(a.publishedAt || a.createdAt)
      }));
      this.setData({ announcements, announcementTruncated: !!r.truncated,
        announcementLoading: false });
    }).catch(e => {
      this.setData({ announcementLoading: false, announcementError: e.message });
    });
  },

  onCreate() {
    wx.navigateTo({ url: '/pages/admin/announcement-edit/announcement-edit' });
  },

  onEdit(e) {
    wx.navigateTo({ url: '/pages/admin/announcement-edit/announcement-edit?id=' + e.currentTarget.dataset.id });
  },

  onToggleStatus(e) {
    const { id, status } = e.currentTarget.dataset;
    const next = status === 'published' ? 'offline' : 'published';
    wx.showLoading({ title: '处理中', mask: true });
    api.call('setAnnouncementStatus', { announcementId: id, status: next })
      .then(() => { wx.hideLoading(); this.load(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onTogglePin(e) {
    const { id, pinned } = e.currentTarget.dataset;
    const isPinned = pinned === true || pinned === 'true';
    wx.showLoading({ title: '处理中', mask: true });
    api.call('updateAnnouncement', { announcementId: id, pinned: !isPinned })
      .then(() => { wx.hideLoading(); this.load(); })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onRetry() { return this.loadApplications(); },

  loadApplications() {
    this.setData({ applicationLoading: true, applicationError: '' });
    return api.call('listVenueApplications', {})
      .then(r => {
        const applications = (r.applications || []).map(a => Object.assign({}, a, {
          createdText: formatDate(a.createdAt),
          statusText: a.status === 'active' ? '已授权' : (a.status === 'pending' ? '申请中' : '已停用')
        }));
        const activeOperators = (r.applications || []).filter(a => a.status === 'active').map(a => ({
          openid: a.openid,
          label: (a.contactName || '场地运营者') + ' ' + shortOpenid(a.openid)
        }));
        this.setData({ applications, activeOperators, applicationTruncated: !!r.truncated,
          applicationLoading: false });
      })
      .catch(e => { this.setData({ applicationError: e.message, applicationLoading: false }); });
  },

  onApprove(e) {
    const openid = e.currentTarget.dataset.openid;
    wx.showLoading({ title: '审批中', mask: true });
    api.call('approveVenueOperator', { openid })
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: '已通过', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenReject(e) {
    this.setData({
      rejectOpen: true, rejectOpenid: e.currentTarget.dataset.openid,
      rejectAction: e.currentTarget.dataset.action || 'reject', rejectReason: ''
    });
  },

  onRejectReason(e) { this.setData({ rejectReason: e.detail.value }); },

  onCancelReject() { this.setData({ rejectOpen: false, rejectReason: '' }); },

  onConfirmReject() {
    const reason = this.data.rejectReason.trim();
    if (!reason) { wx.showToast({ title: '请填写原因', icon: 'none' }); return; }
    wx.showLoading({ title: '提交中', mask: true });
    api.call('disableVenueOperator', { openid: this.data.rejectOpenid, reviewReason: reason })
      .then(() => {
        wx.hideLoading();
        this.setData({ rejectOpen: false, rejectReason: '' });
        wx.showToast({ title: this.data.rejectAction === 'disable' ? '已停用' : '已拒绝', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  onOpenGrant(e) {
    this.setData({ grantOpen: true, grantOpenid: e.currentTarget.dataset.openid, grantVenueIds: '' });
  },

  onGrantVenueIds(e) { this.setData({ grantVenueIds: e.detail.value }); },

  onCancelGrant() { this.setData({ grantOpen: false, grantVenueIds: '' }); },

  onConfirmGrant() {
    const venueIds = this.data.grantVenueIds.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    if (!venueIds.length) { wx.showToast({ title: '请填写场馆 ID', icon: 'none' }); return; }
    wx.showLoading({ title: '授权中', mask: true });
    api.call('grantVenueAccess', { openid: this.data.grantOpenid, venueIds })
      .then(() => {
        wx.hideLoading();
        this.setData({ grantOpen: false, grantVenueIds: '' });
        wx.showToast({ title: '已追加场馆', icon: 'none' });
        return this.loadApplications();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  },

  draftRegion(item, tree) {
    const reg = (item.draft && item.draft.region) || item.region || {};
    let canonical = reg.provinceCode && reg.cityCode && reg.districtCode
      ? regionUtil.namesByCodes(tree, reg) : regionUtil.codesByNames(tree, reg);
    if (!canonical) canonical = { province: '', city: '', district: '', provinceCode: '', cityCode: '', districtCode: '' };
    return canonical;
  },

  refreshSubmittedRegions() {
    const tree = this.data.regionTree || [];
    const list = this.data.submittedVenues.map(item => {
      const canonical = this.draftRegion(item, tree);
      const opts = regionUtil.optionsAt(tree, canonical.provinceCode, canonical.cityCode);
      const idxOf = (arr, code) => (code ? arr.findIndex(x => x.code === code) : -1);
      return Object.assign({}, item, {
        draft: Object.assign({}, item.draft, canonical, {
          provinceOptions: opts.provinces,
          cityOptions: opts.cities,
          districtOptions: opts.districts,
          provinceIndex: Math.max(0, idxOf(opts.provinces, canonical.provinceCode)),
          cityIndex: Math.max(0, idxOf(opts.cities, canonical.cityCode)),
          districtIndex: Math.max(0, idxOf(opts.districts, canonical.districtCode))
        })
      });
    });
    this.setData({ submittedVenues: list });
  },

  buildSubmittedVenues(all) {
    const list = (all || []).filter(v => v.source === 'user_submitted' && v.status === 'pending')
      .map(v => {
        const loc = v.location || {};
        const photoIds = Array.isArray(v.photoIds) ? v.photoIds : [];
        return Object.assign({}, v, {
          submittedOpenidText: shortOpenid(v.submittedBy),
          draft: {
            name: v.name || '',
            address: loc.address || '',
            region: v.region || {},
            isPaid: !!v.isPaid,
            photoId: photoIds[0] || '',
            photoUrl: photoIds[0] || ''
          }
        });
      });
    this.setData({ submittedVenues: list });
    const ids = list.map(v => v.draft.photoId).filter(Boolean);
    return api.resolveAvatars(ids).then(map => {
      const decorated = list.map(v => Object.assign({}, v, {
        draft: Object.assign({}, v.draft, { photoUrl: map[v.draft.photoId] || v.draft.photoUrl })
      }));
      this.setData({ submittedVenues: decorated });
      this.refreshSubmittedRegions();
    }).catch(() => { this.refreshSubmittedRegions(); });
  },

  patchSubmittedDraft(venueId, patch) {
    const venues = this.data.submittedVenues.map(v => v._id === venueId
      ? Object.assign({}, v, { draft: Object.assign({}, v.draft, patch) }) : v);
    this.setData({ submittedVenues: venues });
  },

  onSubmittedRegionChange(e) {
    const { id, level } = e.currentTarget.dataset;
    const idx = Number(e.detail.value);
    const item = this.data.submittedVenues.find(v => v._id === id);
    if (!item) return;
    const list = level === 'province' ? item.draft.provinceOptions
      : level === 'city' ? item.draft.cityOptions : item.draft.districtOptions;
    const picked = list[idx] || null;
    const patch = {};
    if (level === 'province') {
      patch.provinceCode = picked ? picked.code : '';
      patch.cityCode = '';
      patch.districtCode = '';
    } else if (level === 'city') {
      patch.cityCode = picked ? picked.code : '';
      patch.districtCode = '';
    } else {
      patch.districtCode = picked ? picked.code : '';
    }
    this.patchSubmittedDraft(id, patch);
    const tree = this.data.regionTree || [];
    const canonical = this.draftRegion(Object.assign({}, item, {
      draft: Object.assign({}, item.draft, patch)
    }), tree);
    const opts = regionUtil.optionsAt(tree, canonical.provinceCode, canonical.cityCode);
    const idxOf = (arr, code) => (code ? arr.findIndex(x => x.code === code) : -1);
    this.patchSubmittedDraft(id, Object.assign({}, canonical, {
      provinceOptions: opts.provinces,
      cityOptions: opts.cities,
      districtOptions: opts.districts,
      provinceIndex: Math.max(0, idxOf(opts.provinces, canonical.provinceCode)),
      cityIndex: Math.max(0, idxOf(opts.cities, canonical.cityCode)),
      districtIndex: Math.max(0, idxOf(opts.districts, canonical.districtCode))
    }));
  },

  onSubmittedFieldInput(e) {
    const { id, field } = e.currentTarget.dataset;
    this.patchSubmittedDraft(id, { [field]: e.detail.value });
  },

  onSubmittedPaidChange(e) {
    this.patchSubmittedDraft(e.currentTarget.dataset.id, { isPaid: !!e.detail.value });
  },

  onChangeSubmittedPhoto(e) {
    const venueId = e.currentTarget.dataset.id;
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: res => {
        const path = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!path) return;
        const openid = (getApp().globalData || {}).openid || 'unknown';
        const ext = (String(path).split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '') || 'png';
        const cloudPath = 'avatars/venues/' + openid + '-' + Date.now() + '-0.' + ext;
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({ cloudPath, filePath: path })
          .then(uploaded => api.resolveAvatar(uploaded.fileID)
            .then(url => {
              wx.hideLoading();
              this.patchSubmittedDraft(venueId, { photoId: uploaded.fileID, photoUrl: url });
            })
            .catch(err => {
              wx.cloud.deleteFile({ fileList: [uploaded.fileID] }).catch(() => {});
              throw err;
            }))
          .catch(() => {
            wx.hideLoading();
            wx.showToast({ title: '图片上传失败，请稍后重试', icon: 'none' });
          });
      },
      fail: () => {}
    });
  },

  onApproveSubmitted(e) {
    const venueId = e.currentTarget.dataset.id;
    const venue = this.data.submittedVenues.find(v => v._id === venueId);
    if (!venue) return;
    const draft = venue.draft;
    if (!draft.name.trim() || !draft.address.trim() || !draft.provinceCode
      || !draft.cityCode || !draft.districtCode || !draft.photoId) {
      wx.showToast({ title: '请补全名称、照片、地址与省市区', icon: 'none' });
      return;
    }
    const fields = {
      name: draft.name.trim(),
      location: Object.assign({}, venue.location || {}, { address: draft.address.trim() }),
      region: {
        province: draft.province,
        city: draft.city,
        district: draft.district,
        provinceCode: draft.provinceCode,
        cityCode: draft.cityCode,
        districtCode: draft.districtCode
      },
      isPaid: !!draft.isPaid
    };
    const originalPhoto = (venue.photoIds && venue.photoIds[0]) || '';
    if (draft.photoId !== originalPhoto) fields.photoIds = [draft.photoId];
    wx.showLoading({ title: '审核中', mask: true });
    api.call('reviewVenue', { venueId, action: 'approve', fields })
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: '已通过', icon: 'none' });
        return this.loadVenues();
      })
      .catch(err => { wx.hideLoading(); wx.showToast({ title: err.message, icon: 'none' }); });
  }
});
