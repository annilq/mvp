const api = require('../../utils/api');
const view = require('../../utils/venue-view');

const PHONE_RE = /^1\d{10}$/;

function pad2(n) { return String(n).padStart(2, '0'); }

function durationOptions(max) {
  const list = [];
  for (let n = 1; n <= Math.max(1, max); n++) list.push({ value: n, label: n + ' 小时' });
  return list;
}

function timeRangeOf(hours) {
  if (!hours || !hours.length) return '';
  return pad2(hours[0]) + ':00-' + pad2(hours[hours.length - 1] + 1) + ':00';
}

Page({
  data: {
    venueId: '',
    courtId: '',
    date: '',
    hours: [],
    openHours: [],
    startOptions: [],
    startIndex: 0,
    duration: 1,
    durationOptions: [],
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
      const openHours = view.openHoursForCourt(r.slots || [], courtId);
      const exactStart = openHours.indexOf(sorted[0]);
      const startIndex = openHours.length && exactStart >= 0 ? exactStart : 0;
      const maxDuration = openHours.length ? view.maxConsecutiveFrom(openHours, startIndex) : sorted.length;
      let duration = 1;
      if (!openHours.length) duration = sorted.length;
      else if (exactStart >= 0) {
        let matched = 0;
        while (matched < sorted.length && sorted[matched] === openHours[startIndex + matched]) matched++;
        duration = Math.min(Math.max(1, matched), maxDuration);
      }
      const selectedHours = openHours.length
        ? openHours.slice(startIndex, startIndex + duration) : sorted;
      this.setData({
        venue: view.buildVenueView(venue, r.courts || [], {}),
        courtCode: String(court.code || ''),
        physicalLabel: String(court.physicalLabel || '').trim(),
        courtLabel: view.formatCourtLabel(court, style),
        entranceNote: venue.entranceNote || '',
        timeRange: timeRangeOf(selectedHours),
        hours: selectedHours,
        openHours,
        startOptions: openHours.map(h => ({ hour: h, label: pad2(h) + ':00' })),
        startIndex,
        duration,
        durationOptions: durationOptions(maxDuration),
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

  onStartChange(e) {
    const { openHours, duration } = this.data;
    if (!openHours.length) return;
    const startIndex = Number(e.detail && e.detail.value);
    if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex >= openHours.length) return;
    const max = view.maxConsecutiveFrom(openHours, startIndex);
    const nextDuration = Math.min(duration, max);
    const hours = openHours.slice(startIndex, startIndex + nextDuration);
    this.setData({
      startIndex, duration: nextDuration,
      durationOptions: durationOptions(max),
      hours, timeRange: timeRangeOf(hours), formError: ''
    });
  },

  onDurationChange(e) {
    const { openHours, startIndex } = this.data;
    if (!openHours.length) return;
    const max = view.maxConsecutiveFrom(openHours, startIndex);
    const duration = Math.min(Math.max(1, Number(e.detail && e.detail.value) + 1), max);
    const hours = openHours.slice(startIndex, startIndex + duration);
    this.setData({ duration, hours, timeRange: timeRangeOf(hours), formError: '' });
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
