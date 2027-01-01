import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const api = require('../miniprogram/utils/api.js');
const view = require('../miniprogram/utils/venue-view.js');

function loadPage(rel) {
  const path = require.resolve(rel);
  delete require.cache[path];
  let config;
  global.Page = c => { config = c; };
  require(path);
  delete global.Page;
  return config;
}

function instance(config) {
  const page = Object.assign({}, config.data, config);
  page.data = page;
  page.setData = function (patch, cb) {
    Object.assign(this, patch);
    if (cb) cb.call(this);
  };
  return page;
}

function env(respond, initialOpenid = 'o-123') {
  let openid = initialOpenid;
  const calls = [];
  const toasts = [];
  const modals = [];
  const navigations = [];
  const redirects = [];
  const phoneCalls = [];
  global.wx = {
    cloud: {
      callFunction({ name, data }) {
        calls.push({ name, data });
        if (name === 'api' && data.action === 'login') {
          return Promise.resolve({ result: { ok: true, openid: 'o-123', player: { _id: 'p-1' } } });
        }
        return Promise.resolve({ result: respond(name, data) });
      },
      getTempFileURL({ fileList }) {
        return Promise.resolve({
          fileList: fileList.map(id => ({ fileID: id, tempFileURL: 'https://tmp.example/' + id.split('/').pop() }))
        });
      }
    },
    stopPullDownRefresh() {},
    showToast(o) { toasts.push(o); },
    showModal(o) { modals.push(o); if (o.success) o.success({ confirm: true }); },
    navigateTo(o) { navigations.push(o); },
    redirectTo(o) { redirects.push(o); },
    makePhoneCall(o) { phoneCalls.push(o); }
  };
  global.getApp = () => ({ globalData: { openid } });
  return { calls, toasts, modals, navigations, redirects, phoneCalls, setOpenid(v) { openid = v; } };
}

async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const venue = {
  _id: 'v1', name: '南城篮球馆', status: 'active', courtLabelStyle: 'number',
  entranceNote: '从南门进入，从左到右依次为 1、2 号场',
  photoIds: [], openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }]
};
const courts = [
  { _id: 'c1', code: '1', name: '1号场', entranceOrder: 1, status: 'active' },
  { _id: 'c2', code: '2', name: '2号场', physicalLabel: '3号场', entranceOrder: 2, status: 'active' }
];
const date = view.dateOptions()[1];

test('friendlyError maps reservation tokens including duplicate and reject reason', () => {
  assert.equal(api.friendlyError('ALREADY_APPLIED_SLOT'), '你已申请过该时段，请等待场地确认');
  assert.equal(api.friendlyError('REJECT_REASON_REQUIRED'), '请填写拒绝原因');
  assert.equal(api.friendlyError('SLOT_TAKEN'), '该时段已被占用，请拒绝此申请或联系申请人');
  assert.equal(api.friendlyError('ALREADY_APPLIED'), '已提交入驻申请或已是场地运营者');
  assert.equal(api.friendlyError('BAD_PHONE'), '请填写 11 位联系电话');
  assert.equal(api.friendlyError('BAD_ORGANIZER_NAME'), '请填写组织者姓名（不超过 30 字）');
  assert.equal(api.friendlyError('BAD_NOTE'), '备注不能超过 300 字');
  assert.equal(api.friendlyError('BAD_REJECT_REASON'), '拒绝原因不能超过 300 字');
  assert.equal(api.friendlyError('RESERVATION_NOT_APPLIED'), '该申请已处理，请刷新后重试');
  assert.equal(api.friendlyError('BAD_SCOPE'), '预约列表范围不正确');
});

test('reservation-apply shows court label, physical sign, entrance note and submits application', async () => {
  const e = env((name, data) => {
    if (data.action === 'getVenueDetail') return { ok: true, venue, courts, slots: [] };
    if (data.action === 'applyReservation') return { ok: true, reservation: { _id: 'res-1', status: 'applied' } };
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/reservation-apply/reservation-apply.js');
  const page = instance(config);
  config.onLoad.call(page, { venueId: 'v1', courtId: 'c2', date, hours: '9,10' });
  await settle();

  assert.equal(page.venue.name, '南城篮球馆');
  assert.equal(page.courtCode, '2');
  assert.equal(page.physicalLabel, '3号场');
  assert.equal(page.courtLabel, '2号场（现场标牌：3号场）');
  assert.equal(page.entranceNote, '从南门进入，从左到右依次为 1、2 号场');
  assert.equal(page.timeRange, '09:00-11:00');

  config.onSubmit.call(page);
  assert.match(page.formError, /组织者姓名/);
  config.onNameInput.call(page, { detail: { value: '张三' } });
  config.onSubmit.call(page);
  assert.match(page.formError, /11 位联系电话/);
  config.onPhoneInput.call(page, { detail: { value: '13800138000' } });
  config.onNoteInput.call(page, { detail: { value: '凑四人' } });
  config.onSubmit.call(page);
  await settle();

  const apply = e.calls.find(c => c.data && c.data.action === 'applyReservation');
  assert.deepEqual(apply.data.data, {
    venueId: 'v1', courtId: 'c2', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000', note: '凑四人'
  });
  assert.equal(e.redirects[0].url, '/pages/reservation-list/reservation-list');
});

test('reservation-list renders applied, confirmed and rejected statuses with rejectReason', async () => {
  const rows = [
    { _id: 'r1', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date,
      start: '09:00', end: '10:00', status: 'applied', organizerName: '张三', contactPhone: '13800138000' },
    { _id: 'r2', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date,
      start: '10:00', end: '11:00', status: 'confirmed', organizerName: '李四', contactPhone: '13900139000' },
    { _id: 'r3', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date,
      start: '11:00', end: '12:00', status: 'rejected', organizerName: '王五', contactPhone: '13700137000',
      rejectReason: '时段已被占用' }
  ];
  const e = env((name, data) => data.action === 'listReservations'
    ? { ok: true, reservations: rows } : { ok: true });
  const config = loadPage('../miniprogram/pages/reservation-list/reservation-list.js');
  const page = instance(config);
  config.onShow.call(page);
  await settle();

  assert.equal(page.reservations.length, 3);
  assert.deepEqual(page.reservations.map(r => r.statusText), ['已申请，待确认', '已确认', '已拒绝']);
  assert.equal(page.reservations[2].rejectReason, '时段已被占用');
  const calls = e.calls.filter(c => c.data && c.data.action === 'listReservations');
  assert.equal(calls[0].data.data.scope, 'mine');
});

test('venue-manage shows pending count badge, contacts applicant, confirms and rejects with reason', async () => {
  const pending = [{
    _id: 'res-1', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date,
    start: '09:00', end: '11:00', status: 'applied', organizerName: '张三',
    contactPhone: '13800138000', note: '凑四人'
  }];
  const e = env((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [venue] };
    if (data.action === 'listVenueCourts') return { ok: true, venue, courts };
    if (data.action === 'getVenueSlots') return { ok: true, slots: [], truncated: false };
    if (data.action === 'listReservations') return { ok: true, reservations: pending, pendingCount: 1, truncated: false };
    if (data.action === 'rejectReservation' && !data.data.rejectReason) return { ok: false, error: 'REJECT_REASON_REQUIRED' };
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  assert.equal(page.pendingCount, 1);
  assert.equal(page.pendingReservations.length, 1);
  assert.equal(page.pendingReservations[0].timeRange, '09:00-11:00');

  config.onContactApplicant.call(page, { currentTarget: { dataset: { index: 0 } } });
  assert.equal(e.phoneCalls[0].phoneNumber, '13800138000');

  config.onConfirmReservation.call(page, { currentTarget: { dataset: { index: 0 } } });
  await settle();
  const confirm = e.calls.find(c => c.data && c.data.action === 'confirmReservation');
  assert.deepEqual(confirm.data.data, { reservationId: 'res-1' });
  assert.equal(e.toasts[0].title, '已确认预约');

  config.onRejectReservation.call(page, { currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.rejectModalOpen, true);
  config.onConfirmReject.call(page);
  await settle();
  assert.equal(page.rejectError, '请填写拒绝原因');
  assert.equal(page.rejectModalOpen, true);

  config.onRejectReasonInput.call(page, { detail: { value: '时段冲突' } });
  config.onConfirmReject.call(page);
  await settle();
  const reject = e.calls.find(c => c.data && c.data.action === 'rejectReservation' && c.data.data.rejectReason);
  assert.deepEqual(reject.data.data, { reservationId: 'res-1', rejectReason: '时段冲突' });
  assert.equal(page.rejectModalOpen, false);
});

test('venue-detail accepts venueId and passes consecutive open hours to reservation-apply selector', async () => {
  const slots = [];
  for (let h = 0; h < 24; h++) {
    slots.push({
      key: 'c2_' + date + '_' + h, courtId: 'c2', date, hour: h,
      start: String(h).padStart(2, '0') + ':00',
      end: String(h + 1).padStart(2, '0') + ':00',
      status: h >= 9 && h <= 13 ? 'open' : 'closed'
    });
  }
  const e = env((name, data) => data.action === 'getVenueDetail'
    ? { ok: true, venue, courts, slots } : { ok: true });

  const detail = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const dp = instance(detail);
  detail.onLoad.call(dp, { venueId: 'v1', date });
  await settle();
  assert.equal(dp.venueId, 'v1');
  // 只保留运营者开放的小时（9-13），不再铺满 24 个时间点
  assert.deepEqual(dp.slotGroups.find(g => g.courtId === 'c2').rows.map(r => r.hour), [9, 10, 11, 12, 13]);
  detail.onSlotTap.call(dp, { currentTarget: { dataset: { status: 'open', courtId: 'c2', hour: 9 } } });
  assert.match(e.navigations[0].url, /venueId=v1/);
  assert.match(e.navigations[0].url, /hours=9(?:%2C|,)(?:10(?:%2C|,))?11/);

  const fallback = instance(detail);
  detail.onLoad.call(fallback, { id: 'v1', date });
  await settle();
  assert.equal(fallback.venueId, 'v1');

  const apply = loadPage('../miniprogram/pages/reservation-apply/reservation-apply.js');
  const ap = instance(apply);
  apply.onLoad.call(ap, { venueId: 'v1', courtId: 'c2', date, hours: '9,10' });
  await settle();
  assert.deepEqual(ap.openHours, [9, 10, 11, 12, 13]);
  assert.equal(ap.startIndex, 0);
  assert.equal(ap.duration, 2);
  assert.deepEqual(ap.hours, [9, 10]);
  assert.equal(ap.timeRange, '09:00-11:00');
  assert.equal(ap.durationOptions.length, 5);

  apply.onDurationChange.call(ap, { detail: { value: 3 } });
  assert.deepEqual(ap.hours, [9, 10, 11, 12]);
  assert.equal(ap.timeRange, '09:00-13:00');
  apply.onStartChange.call(ap, { detail: { value: 2 } });
  assert.deepEqual(ap.hours, [11, 12, 13]);
  apply.onNameInput.call(ap, { detail: { value: '张三' } });
  apply.onPhoneInput.call(ap, { detail: { value: '13800138000' } });
  apply.onSubmit.call(ap);
  await settle();
  const call = e.calls.find(c => c.data && c.data.action === 'applyReservation');
  assert.deepEqual(call.data.data.hours, [11, 12, 13]);
});
