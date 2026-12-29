const api = require('../../utils/api');
const view = require('../../utils/venue-view');

const PHONE_RE = /^1\d{10}$/;

function pad2(n) { return String(n).padStart(2, '0'); }

Page({
  data: {
    venueId: '',
    courtId: '',
    date: '',
    hours: [],
    venue: null,
    courtCode: '',
    physicalLabel: '',
    courtLabel: '',
    entranceNote: '',
    timeRange: '',
    organizerName: '',
    contactPhone: '',
    note: '',
    submitting: false,
    loading: true,
    error: '',
    formError: '',
    authRequired: false
  },

  onLoad(options = {}) {
    const hours = String(options.hours || '').split(',')
      .map(s => Number(s)).filter(n => Number.isInteger(n) && n >= 0 && n < 24);
    this.setData({
      venueId: options.venueId || '',
      courtId: options.courtId || '',
      date: options.date || '',
      hours
    }, () => this.load());
  },

  onPullDownRefresh() {
    if (!this.isAuthenticated() || !this.data.venueId) { wx.stopPullDownRefresh(); return; }
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  isAuthenticated() {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.openid);
  },

  login() {
    return wx.cloud.callFunction({ name: 'login' }).then(res => {
      const r = res.result || {};
      if (!r.openid) throw new Error('获取身份失败，请稍后重试');
      const app = getApp();
      if (app && app.globalData) app.globalData.openid = r.openid;
      this.setData({ authRequired: false });
      return this.load();
    }).catch(e => {
      this.setData({ loading: false, error: e.message || '登录失败，请稍后重试' });
    });
  },

  load() {
    if (!this.isAuthenticated()) {
      this.setData({ venue: null, loading: false, authRequired: true, error: '请先登录后再提交预约申请' });
      return Promise.resolve();
    }
    const { venueId, courtId, date, hours } = this.data;
    if (!venueId || !courtId || !date || !hours.length) {
      this.setData({ venue: null, loading: false, error: '缺少预约时段，请从场馆详情重新选择' });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '', formError: '', authRequired: false });
    return api.call('getVenueDetail', { venueId, date }).then(r => {
      const venue = r.venue || {};
      const style = venue.courtLabelStyle || 'number';
      const court = (r.courts || []).find(c => c && c._id === courtId && c.status === 'active');
      if (!court) throw new Error(api.friendlyError('COURT_NOT_FOUND'));
      const sorted = hours.slice().sort((a, b) => a - b);
      const timeRange = pad2(sorted[0]) + ':00-' + pad2(sorted[sorted.length - 1] + 1) + ':00';
      this.setData({
        venue: view.buildVenueView(venue, r.courts || [], {}),
        courtCode: String(court.code || ''),
        physicalLabel: String(court.physicalLabel || '').trim(),
        courtLabel: view.formatCourtLabel(court, style),
        entranceNote: venue.entranceNote || '',
        timeRange,
        hours: sorted,
        loading: false,
        error: ''
      });
    }).catch(e => {
      this.setData({ venue: null, loading: false, error: e.message });
    });
  },

  onNameInput(e) {
    this.setData({ organizerName: (e.detail && e.detail.value) || '', formError: '' });
  },

  onPhoneInput(e) {
    this.setData({ contactPhone: (e.detail && e.detail.value) || '', formError: '' });
  },

  onNoteInput(e) {
    this.setData({ note: (e.detail && e.detail.value) || '', formError: '' });
  },

  onSubmit() {
    if (this.data.submitting) return;
    const organizerName = String(this.data.organizerName || '').trim();
    const contactPhone = String(this.data.contactPhone || '').trim();
    const note = String(this.data.note || '').trim();
    if (!organizerName || Array.from(organizerName).length > 30) {
      this.setData({ formError: api.friendlyError('BAD_ORGANIZER_NAME') });
      return;
    }
    if (!PHONE_RE.test(contactPhone)) {
      this.setData({ formError: api.friendlyError('BAD_PHONE') });
      return;
    }
    if (Array.from(note).length > 300) {
      this.setData({ formError: api.friendlyError('BAD_NOTE') });
      return;
    }
    this.setData({ submitting: true, formError: '' });
    return api.call('applyReservation', {
      venueId: this.data.venueId,
      courtId: this.data.courtId,
      date: this.data.date,
      hours: this.data.hours,
      organizerName,
      contactPhone,
      note
    }).then(() => {
      this.setData({ submitting: false });
      wx.showToast({ title: '已提交申请，待场地确认', icon: 'none' });
      wx.navigateTo({ url: '/pages/reservation-list/reservation-list' });
    }).catch(e => {
      this.setData({ submitting: false, formError: e.message });
    });
  }
});
