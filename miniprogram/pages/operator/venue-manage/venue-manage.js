const api = require('../../../utils/api');
const view = require('../../../utils/venue-view');

function buildRows(courts, style) {
  const list = (courts || []).slice().sort((a, b) => (a.entranceOrder || 0) - (b.entranceOrder || 0));
  return list.map((c, i) => {
    const codeDraft = c.code || '';
    const physicalDraft = c.physicalLabel || '';
    return Object.assign({}, c, {
      codeDraft,
      physicalDraft,
      previewLabel: draftPreview(Object.assign({}, c, { codeDraft, physicalDraft }), style),
      statusText: c.status === 'disabled' ? '已停用' : '已启用',
      canMoveUp: i > 0,
      canMoveDown: i < list.length - 1
    });
  });
}

function draftPreview(court, style) {
  const oldDefault = view.defaultCourtName(style, court.code);
  const baseName = court.name === oldDefault ? view.defaultCourtName(style, court.codeDraft) : court.name;
  return view.formatCourtLabel({ code: court.codeDraft, name: baseName, physicalLabel: court.physicalDraft }, style);
}

Page({
  data: {
    venueId: '',
    venueIndex: 0,
    venues: [],
    venueNames: [],
    venue: null,
    courts: [],
    previewLines: [],
    slotDate: view.todayDate(),
    dates: view.dateOptions(),
    slotGroups: [],
    slotTruncated: false,
    slotLoading: false,
    slotError: '',
    blockModalOpen: false,
    blockTarget: null,
    blockReason: '',
    pendingReservations: [],
    pendingCount: 0,
    pendingLoading: false,
    pendingError: '',
    rejectModalOpen: false,
    rejectTarget: null,
    rejectReason: '',
    cancelLogs: [],
    cancelLogLoading: false,
    cancelLogError: '',
    cancelLogTruncated: false,
    legend: view.SLOT_LEGEND,
    addCode: '',
    addPhysicalLabel: '',
    addPreview: '',
    loading: true,
    saving: false,
    error: '',
    authRequired: false
  },

  onLoad(options = {}) {
    this.setData({ venueId: options.venueId || '' }, () => this.load());
  },

  onShow() {
    if (this._didLoad) this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  isAuthenticated() {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.openid);
  },

  load() {
    if (!this.isAuthenticated()) {
      this.setData({ venue: null, courts: [], previewLines: [], venues: [], loading: false,
        authRequired: true, error: '请先登录后再管理场馆' });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '', authRequired: false });
    return api.call('listVenues', { review: true }).then(r => {
      const venues = r.venues || [];
      if (!venues.length) {
        this.setData({ venues: [], venueNames: [], venue: null, courts: [], previewLines: [],
          venueId: '', venueIndex: 0, loading: false, error: '' });
        return;
      }
      let venueIndex = 0;
      if (this.data.venueId) {
        const found = venues.findIndex(v => v._id === this.data.venueId);
        if (found >= 0) venueIndex = found;
      }
      this.setData({
        venues,
        venueNames: venues.map(v => v.name || '未命名场馆'),
        venueIndex,
        venueId: venues[venueIndex]._id
      });
      return this.loadCourts().then(() => this.loadPending()).then(() => this.loadCancelLogs());
    }).then(() => { this._didLoad = true; })
      .catch(e => { this._didLoad = true; this.setData({ loading: false, error: e.message }); });
  },

  loadCancelLogs() {
    this.setData({ cancelLogLoading: true, cancelLogError: '' });
    return api.call('listAdminLogs', { action: 'cancelReservation' }).then(r => {
      const logs = (r.logs || []).map(l => {
        const d = new Date(l.createdAt && l.createdAt.$date ? l.createdAt.$date : l.createdAt);
        const pad = n => String(n).padStart(2, '0');
        const createdText = isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + pad(d.getMonth() + 1)
          + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        return Object.assign({}, l, { createdText });
      });
      this.setData({ cancelLogs: logs, cancelLogTruncated: !!r.truncated, cancelLogLoading: false });
    }).catch(e => this.setData({ cancelLogs: [], cancelLogLoading: false, cancelLogError: e.message }));
  },

  loadPending() {
    if (!this.data.venueId) {
      this.setData({ pendingReservations: [], pendingCount: 0, pendingLoading: false, pendingError: '' });
      return Promise.resolve();
    }
    this.setData({ pendingLoading: true, pendingError: '' });
    return api.call('listReservations', { scope: 'venue' }).then(r => {
      const rows = (r.reservations || []).filter(item => view.isPendingApplied(item));
      const pending = rows.map(item => Object.assign({}, item, {
        statusText: '已申请，待确认',
        timeRange: item.start && item.end ? item.start + '-' + item.end : ''
      }));
      this.setData({
        pendingReservations: pending,
        pendingCount: typeof r.pendingCount === 'number' ? r.pendingCount : pending.length,
        pendingLoading: false,
        pendingError: ''
      });
    }).catch(e => this.setData({
      pendingReservations: [], pendingCount: 0, pendingLoading: false, pendingError: e.message
    }));
  },

  onContactApplicant(e) {
    const idx = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const item = (this.data.pendingReservations || [])[idx];
    if (!item || !item.contactPhone) return;
    wx.makePhoneCall({ phoneNumber: item.contactPhone });
  },

  onConfirmReservation(e) {
    const idx = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const item = (this.data.pendingReservations || [])[idx];
    if (!item) return;
    this.setData({ pendingError: '' });
    return api.call('confirmReservation', { reservationId: item._id }).then(() => {
      wx.showToast({ title: '已确认预约', icon: 'success' });
      return Promise.all([this.loadPending(), this.loadDaySlots()]);
    }).catch(err => {
      this.setData({ pendingError: err.message });
      wx.showToast({ title: err.message, icon: 'none' });
    });
  },

  onRejectReservation(e) {
    const idx = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const item = (this.data.pendingReservations || [])[idx];
    if (!item) return;
    this.setData({ rejectModalOpen: true, rejectTarget: item, rejectReason: '', pendingError: '' });
  },

  onRejectReasonInput(e) {
    this.setData({ rejectReason: (e.detail && e.detail.value) || '' });
  },

  onCancelReject() {
    this.setData({ rejectModalOpen: false, rejectTarget: null, rejectReason: '' });
  },

  onConfirmReject() {
    const target = this.data.rejectTarget;
    if (!target) return;
    return api.call('rejectReservation', {
      reservationId: target._id,
      rejectReason: this.data.rejectReason
    }).then(() => {
      this.setData({ rejectModalOpen: false, rejectTarget: null, rejectReason: '', pendingError: '' });
      wx.showToast({ title: '已拒绝申请', icon: 'none' });
      return this.loadPending();
    }).catch(err => {
      this.setData({ pendingError: err.message });
      wx.showToast({ title: err.message, icon: 'none' });
    });
  },

  loadCourts() {
    if (!this.data.venueId) return Promise.resolve();
    return api.call('listVenueCourts', { venueId: this.data.venueId }).then(r => {
      const venue = r.venue || {};
      const style = venue.courtLabelStyle || 'number';
      const layoutPhotoId = venue.layoutPhotoId || '';
      return api.resolveAvatars(layoutPhotoId ? [layoutPhotoId] : []).then(urlMap => {
        const courts = buildRows(r.courts || [], style);
        const addCode = view.suggestCourtCode(courts, style);
        this.setData({
          venue: Object.assign({}, venue, {
            layoutPhotoUrl: layoutPhotoId ? ((urlMap && urlMap[layoutPhotoId]) || layoutPhotoId) : ''
          }),
          courts,
          previewLines: courts.map(c => c.previewLabel),
          addCode,
          addPreview: addCode ? view.defaultCourtName(style, addCode) : '已达 20 个场上限',
          loading: false,
          error: ''
        });
        return this.loadDaySlots();
      });
    }).catch(e => this.setData({ loading: false, error: e.message }));
  },

  loadDaySlots() {
    if (!this.data.venueId) return Promise.resolve();
    this.setData({ slotLoading: true, slotError: '' });
    return api.call('getVenueSlots', {
      venueId: this.data.venueId,
      date: this.data.slotDate,
      forOperator: true
    }).then(r => {
      const labels = {};
      (this.data.courts || []).forEach(c => { labels[c._id] = c.previewLabel; });
      const slotGroups = view.groupSlotGrid(this.data.courts, r.slots || [], {
        style: (this.data.venue && this.data.venue.courtLabelStyle) || 'number',
        labels,
        operator: true
      });
      this.setData({ slotGroups, slotTruncated: !!r.truncated, slotLoading: false, slotError: '' });
    }).catch(e => this.setData({ slotGroups: [], slotTruncated: false, slotLoading: false,
      slotError: e.message }));
  },

  onSlotDateChange(e) {
    const slotDate = e.detail && e.detail.value;
    if (slotDate && slotDate !== this.data.slotDate) {
      this.setData({ slotDate }, () => this.loadDaySlots());
    }
  },

  onSlotTap(e) {
    const d = (e.currentTarget && e.currentTarget.dataset) || {};
    if (d.status === 'open') {
      this.setData({ blockModalOpen: true, blockTarget: d, blockReason: '' });
      return;
    }
    if (d.status === 'blocked') {
      wx.showModal({
        title: '解锁时段',
        content: '确认解锁 ' + d.range + '？锁场原因：' + (d.blockReason || '未填写'),
        success: res => {
          if (res && res.confirm) this.runSlotAction('unblockVenueSlot', {
            venueId: this.data.venueId, courtId: d.courtId, date: this.data.slotDate, hour: d.hour
          });
        }
      });
      return;
    }
    wx.showToast({ title: view.slotStateText(d.status), icon: 'none' });
  },

  onBlockReasonInput(e) {
    this.setData({ blockReason: (e.detail && e.detail.value) || '' });
  },

  onCancelBlock() {
    this.setData({ blockModalOpen: false, blockTarget: null, blockReason: '' });
  },

  onConfirmBlock() {
    const d = this.data.blockTarget;
    if (!d) return;
    this.runSlotAction('blockVenueSlot', {
      venueId: this.data.venueId, courtId: d.courtId, date: this.data.slotDate,
      hour: d.hour, blockReason: this.data.blockReason
    });
  },

  runSlotAction(action, data) {
    return api.call(action, data).then(() => {
      this.setData({ blockModalOpen: false, blockTarget: null, blockReason: '', slotError: '' });
      return this.loadDaySlots();
    }).catch(e => this.setData({ slotError: e.message }));
  },

  run(action, data) {
    this.setData({ saving: true, error: '' });
    return api.call(action, data).then(() => {
      this.setData({ saving: false });
      return this.loadCourts();
    }).catch(e => this.setData({ saving: false, error: e.message }));
  },

  onVenueChange(e) {
    const index = Number((e.detail || {}).value || 0);
    const venues = this.data.venues || [];
    if (!venues[index]) return;
    this.setData({ venueIndex: index, venueId: venues[index]._id }, () => this.loadCourts());
  },

  onCodeInput(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const value = ((e.detail || {}).value) || '';
    const courts = (this.data.courts || []).slice();
    if (!courts[index]) return;
    const style = (this.data.venue && this.data.venue.courtLabelStyle) || 'number';
    courts[index] = Object.assign({}, courts[index], {
      codeDraft: value,
      previewLabel: draftPreview(Object.assign({}, courts[index], { codeDraft: value }), style)
    });
    this.setData({ courts, previewLines: courts.map(c => c.previewLabel) });
  },

  onPhysicalInput(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const value = ((e.detail || {}).value) || '';
    const courts = (this.data.courts || []).slice();
    if (!courts[index]) return;
    const style = (this.data.venue && this.data.venue.courtLabelStyle) || 'number';
    courts[index] = Object.assign({}, courts[index], {
      physicalDraft: value,
      previewLabel: draftPreview(Object.assign({}, courts[index], { physicalDraft: value }), style)
    });
    this.setData({ courts, previewLines: courts.map(c => c.previewLabel) });
  },

  onSaveCourt(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const row = (this.data.courts || [])[index];
    if (!row) return;
    return this.run('updateCourt', {
      courtId: row._id,
      code: row.codeDraft,
      physicalLabel: row.physicalDraft
    });
  },

  move(index, delta) {
    const courts = (this.data.courts || []).slice();
    const target = index + delta;
    if (!courts[index] || target < 0 || target >= courts.length) return;
    const item = courts.splice(index, 1)[0];
    courts.splice(target, 0, item);
    const orders = courts.map((c, i) => ({ courtId: c._id, entranceOrder: i + 1 }));
    return this.run('reorderCourts', { venueId: this.data.venueId, orders });
  },

  onMoveUp(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    return this.move(index, -1);
  },

  onMoveDown(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    return this.move(index, 1);
  },

  onAddCodeInput(e) {
    const addCode = ((e.detail || {}).value) || '';
    const style = (this.data.venue && this.data.venue.courtLabelStyle) || 'number';
    this.setData({ addCode, addPreview: addCode ? view.defaultCourtName(style, addCode) : '' });
  },

  onAddPhysicalInput(e) {
    const addPhysicalLabel = ((e.detail || {}).value) || '';
    const style = (this.data.venue && this.data.venue.courtLabelStyle) || 'number';
    const addCode = this.data.addCode;
    this.setData({
      addPhysicalLabel,
      addPreview: addCode ? view.formatCourtLabel({ code: addCode, physicalLabel: addPhysicalLabel }, style) : ''
    });
  },

  onAddCourt() {
    return this.run('addCourt', {
      venueId: this.data.venueId,
      code: this.data.addCode,
      physicalLabel: this.data.addPhysicalLabel
    });
  },

  onToggleStatus(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const row = (this.data.courts || [])[index];
    if (!row) return;
    return this.run('setCourtStatus', {
      courtId: row._id,
      status: row.status === 'disabled' ? 'active' : 'disabled'
    });
  },

  onDeleteCourt(e) {
    const index = Number(((e.currentTarget || {}).dataset || {}).index || 0);
    const row = (this.data.courts || [])[index];
    if (!row) return;
    wx.showModal({
      title: '删除场地',
      content: '确认删除「' + row.previewLabel + '」？已有预约的场地不能删除。',
      success: res => {
        if (res && res.confirm) this.run('deleteCourt', { courtId: row._id });
      }
    });
  },

  onPreviewLayout() {
    const url = this.data.venue && this.data.venue.layoutPhotoUrl;
    if (url) wx.previewImage({ urls: [url], current: url });
  },

  onEditVenue() {
    if (!this.data.venueId) return;
    wx.navigateTo({ url: '/pages/admin/venue-edit/venue-edit?id=' + this.data.venueId });
  },

  onOpenBooking() {
    if (!this.data.venueId) return;
    wx.navigateTo({ url: '/pages/venue-detail/venue-detail?id=' + this.data.venueId });
  }
});
