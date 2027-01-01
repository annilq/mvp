import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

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

function env(respond, modalResults = [{ confirm: true, content: '临时有事' }]) {
  const calls = [];
  const toasts = [];
  const modals = [];
  const navigations = [];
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
    showModal(o) {
      modals.push(o);
      const result = Array.isArray(modalResults) ? modalResults[modals.length - 1] || modalResults[0] : modalResults;
      if (o.success) o.success(result);
    },
    showLoading() {},
    hideLoading() {},
    navigateTo(o) { navigations.push(o); },
    makePhoneCall() {}
  };
  global.getApp = () => ({ globalData: { openid: 'o-123' } });
  return { calls, toasts, modals, navigations };
}

async function settle() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

const venue = {
  _id: 'v1', name: '南城篮球馆', status: 'active', courtLabelStyle: 'number',
  entranceNote: '从南门进入', photoIds: [],
  openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }]
};
const courts = [{ _id: 'c1', code: '1', name: '1号场', entranceOrder: 1, status: 'active' }];
const futureDate = view.dateOptions()[2];
const pastDate = view.dateOptions()[0];

test('friendlyError covers cancellation ownership, reason and past errors', () => {
  assert.equal(api.friendlyError('RESERVATION_NOT_OWNER'), '只能撤回或取消自己的预约，或由场馆运营者取消');
  assert.equal(api.friendlyError('BAD_CANCEL_REASON'), '取消原因不能超过 300 字');
  assert.equal(api.friendlyError('RESERVATION_PAST'), '时段已开始，不能取消');
  assert.equal(api.friendlyError('ALREADY_APPLIED_SLOT'), '你已申请过该时段，请等待场地确认');
  assert.equal(api.friendlyError('NOT_OPERATOR'), '只有运营人员可以执行此操作');
});

test('reservation-list renders expired, cancelled and withdraw/cancel actions', async () => {
  const rows = [
    { _id: 'r1', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date: futureDate,
      start: '09:00', end: '10:00', status: 'applied', organizerName: '张三', contactPhone: '13800138000' },
    { _id: 'r2', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date: futureDate,
      start: '11:00', end: '12:00', status: 'confirmed', organizerName: '张三', contactPhone: '13800138000' },
    { _id: 'r3', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date: pastDate,
      start: '09:00', end: '10:00', status: 'expired', organizerName: '张三', contactPhone: '13800138000' },
    { _id: 'r4', venueId: 'v1', venueName: '南城篮球馆', courtLabel: '1号场', date: pastDate,
      start: '11:00', end: '12:00', status: 'cancelled', organizerName: '张三', contactPhone: '13800138000',
      cancelReason: '临时有事' }
  ];
  const e = env((name, data) => data.action === 'listReservations'
    ? { ok: true, reservations: rows } : { ok: true }, [
    { confirm: true }, { confirm: true, content: '临时有事' }
  ]);
  const config = loadPage('../miniprogram/pages/reservation-list/reservation-list.js');
  const page = instance(config);
  config.onShow.call(page);
  await settle();

  assert.deepEqual(page.reservations.map(r => r.statusText),
    ['已申请，待确认', '已确认', '已过期', '已取消']);
  assert.deepEqual(page.reservations.map(r => r.canWithdraw), [true, false, false, false]);
  assert.deepEqual(page.reservations.map(r => r.canCancel), [false, true, false, false]);
  assert.equal(page.reservations[3].cancelReason, '临时有事');

  config.onWithdrawReservation.call(page, { currentTarget: { dataset: { index: 0 } } });
  await settle();
  const withdraw = e.calls.find(c => c.data && c.data.action === 'cancelReservation');
  assert.deepEqual(withdraw.data.data, { reservationId: 'r1' });
  assert.equal(e.toasts[0].title, '已撤回申请');

  config.onCancelReservation.call(page, { currentTarget: { dataset: { index: 1 } } });
  await settle();
  const cancel = e.calls.filter(c => c.data && c.data.action === 'cancelReservation');
  assert.equal(cancel.length, 2);
  assert.deepEqual(cancel[1].data.data, { reservationId: 'r2', cancelReason: '临时有事' });
  assert.equal(e.toasts[1].title, '已取消预约');
});

test('admin home loads reservation overview and links to feedback list without exposing cancel logs', async () => {
  const reservations = [
    { _id: 'r1', venueId: 'v1', courtId: 'c1', venueName: '南城篮球馆', courtLabel: '1号场',
      date: '2026-12-30', start: '09:00', end: '10:00', status: 'confirmed',
      organizerName: '张三', contactPhone: '13800138000', createdAt: new Date(0) }
  ];
  const e = env((name, data) => {
    if (data.action === 'listReservations') return { ok: true, reservations, truncated: false };
    return { ok: true, announcements: [], applications: [], venues: [] };
  });
  const config = loadPage('../miniprogram/pages/admin/home/home.js');
  const page = instance(config);
  config.onShow.call(page);
  await settle();

  assert.equal(page.reservations.length, 1);
  assert.equal(page.reservations[0].statusText, '已确认');
  assert.equal(page.reservations[0].timeRange, '09:00-10:00');
  assert.equal(e.calls.some(c => c.data && c.data.action === 'listReservations'
    && c.data.data.scope === 'all'), true);
  assert.equal(e.calls.some(c => c.data && c.data.action === 'listAdminLogs'), false);
  config.onOpenFeedback.call(page);
  assert.equal(e.navigations[0].url, '/pages/feedback-list/feedback-list');

  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/admin/home/home.wxml'), 'utf8');
  assert.equal(wxml.includes('取消预约日志'), false);
  assert.match(wxml, /bindtap="onOpenFeedback"[\s\S]*?查看意见反馈/);
});

test('venue-manage keeps error and loading states outside venue data and recovers by retry', async () => {
  let failPending = true;
  let failSlots = true;
  const e = env((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [venue] };
    if (data.action === 'listVenueCourts') return { ok: true, venue, courts };
    if (data.action === 'getVenueSlots') {
      return failSlots ? { ok: false, error: 'REQUEST_FAILED' } : { ok: true, slots: [], truncated: false };
    }
    if (data.action === 'listReservations') {
      return failPending ? { ok: false, error: 'REQUEST_FAILED' }
        : { ok: true, reservations: [], pendingCount: 0, truncated: false };
    }
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  assert.match(page.pendingError, /请求未完成/);
  assert.match(page.slotError, /请求未完成/);
  assert.equal(e.calls.some(c => c.data && c.data.action === 'listAdminLogs'), false);
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/operator/venue-manage/venue-manage.wxml'), 'utf8');
  assert.equal(wxml.includes('取消预约日志'), false);
  const venueBlockStart = wxml.indexOf('<block wx:if="{{venue}}">');
  const venueBlockEnd = wxml.indexOf('</block>', venueBlockStart);
  const outside = wxml.slice(0, venueBlockStart) + wxml.slice(venueBlockEnd);
  assert.match(outside, /wx:if="{{pendingError}}"/);
  assert.match(outside, /bindtap="loadPending"/);
  assert.match(outside, /wx:if="{{slotError}}"/);
  assert.match(outside, /bindtap="loadDaySlots"/);
  assert.equal(wxml.slice(venueBlockStart, venueBlockEnd).includes('class="u-err"'), false);

  failPending = false;
  failSlots = false;
  config.loadPending.call(page);
  config.loadDaySlots.call(page);
  await settle();
  assert.equal(page.pendingError, '');
  assert.equal(page.slotError, '');
});
