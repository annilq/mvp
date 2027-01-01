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
    navigateTo(o) { navigations.push(o); }
  };
  global.getApp = () => ({ globalData: { openid } });
  return { calls, toasts, modals, navigations, setOpenid(v) { openid = v; } };
}

async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const venue = {
  _id: 'v1', name: '南城篮球馆', status: 'active', courtLabelStyle: 'number',
  photoIds: [], openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '12:00' }]
};
const courts = [
  { _id: 'c1', code: '1', name: '1号场', entranceOrder: 1, status: 'active' },
  { _id: 'c2', code: '2', name: '2号场', physicalLabel: '3号场', entranceOrder: 2, status: 'active' }
];
const slotDate = view.dateOptions()[1];

const slots = [
  { key: 'c1_' + slotDate + '_8', courtId: 'c1', date: slotDate, hour: 8,
    start: '08:00', end: '09:00', status: 'open' },
  { key: 'c1_' + slotDate + '_9', courtId: 'c1', date: slotDate, hour: 9,
    start: '09:00', end: '10:00', status: 'reserved' },
  { key: 'c1_' + slotDate + '_10', courtId: 'c1', date: slotDate, hour: 10,
    start: '10:00', end: '11:00', status: 'blocked', blockReason: '线下电话预约' },
  { key: 'c1_' + slotDate + '_11', courtId: 'c1', date: slotDate, hour: 11,
    start: '11:00', end: '12:00', status: 'mine' },
  { key: 'c1_' + slotDate + '_12', courtId: 'c1', date: slotDate, hour: 12,
    start: '12:00', end: '13:00', status: 'closed' },
  { key: 'c1_' + slotDate + '_13', courtId: 'c1', date: slotDate, hour: 13,
    start: '13:00', end: '14:00', status: 'past' },
  { key: 'c2_' + slotDate + '_8', courtId: 'c2', date: slotDate, hour: 8,
    start: '08:00', end: '09:00', status: 'open' }
];

test('groupSlotGrid builds six-state rows and keeps operator flags separate', () => {
  const groups = view.groupSlotGrid(courts, slots, { labels: { c1: '1号场', c2: '2号场（现场标牌：3号场）' } });
  assert.deepEqual(groups.map(g => g.displayLabel), ['1号场', '2号场（现场标牌：3号场）']);
  assert.deepEqual(groups[0].rows.map(r => r.status),
    ['open', 'reserved', 'blocked', 'mine', 'closed', 'past']);
  assert.deepEqual(groups[0].rows.map(r => r.statusText),
    ['可约', '已约', '锁场', '已申请，待确认', '未开放', '已过期']);
  assert.equal(groups[0].rows[0].canApply, true);
  assert.equal(groups[0].rows[0].canBlock, false);

  const operator = view.groupSlotGrid(courts, slots, { operator: true });
  assert.equal(operator[0].rows[0].canBlock, true);
  assert.equal(operator[0].rows[0].canApply, false);
  assert.equal(operator[0].rows[2].canUnblock, true);
  assert.equal(view.slotStateText('blocked'), '锁场');
  assert.equal(view.formatSlotRange(9), '09:00-10:00');
  assert.equal(view.dateOptions(new Date(2026, 11, 29)).length, 8);
});

test('venue detail renders only bookable-hours slots, switches date and reports non-open taps', async () => {
  const e = env(() => ({ ok: true, venue, courts, slots, truncated: false }));
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v1', date: slotDate });
  await settle();

  assert.equal(page.slotGroups.length, 2);
  // 未开放的 12 点不渲染：只剩运营时间内的可约/已约/锁场/已申请/已过期
  assert.deepEqual(page.slotGroups[0].rows.map(r => r.status),
    ['open', 'reserved', 'blocked', 'mine', 'past']);
  assert.equal(page.legend.length, 5);
  assert.equal(page.legend.some(l => l.status === 'closed'), false);
  assert.equal(page.truncated, false);

  config.onSlotTap.call(page, { currentTarget: { dataset: { status: 'reserved' } } });
  assert.equal(e.toasts[0].title, '已约');
  config.onSlotTap.call(page, { currentTarget: { dataset: { status: 'blocked' } } });
  assert.match(e.toasts[1].title, /锁场/);
  config.onSlotTap.call(page, { currentTarget: { dataset: { status: 'past' } } });
  assert.equal(e.toasts[2].title, '该时段已过期');
  config.onSlotTap.call(page, { currentTarget: { dataset: { status: 'open', courtId: 'c1', hour: 8 } } });
  assert.equal(e.navigations.length, 1);
  assert.match(e.navigations[0].url, /^\/pages\/reservation-apply\/reservation-apply\?/);
  assert.match(e.navigations[0].url, /hours=8/);

  const next = view.dateOptions()[2];
  config.onDateChange.call(page, { detail: { value: next } });
  await settle();
  const detailCalls = e.calls.filter(c => c.data && c.data.action === 'getVenueDetail');
  assert.equal(detailCalls.length, 2);
  assert.equal(detailCalls[1].data.data.date, next);
});

test('venue manage day grid locks with reason and unlocks with confirm', async () => {
  const e = env((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [venue] };
    if (data.action === 'listVenueCourts') return { ok: true, venue, courts };
    if (data.action === 'getVenueSlots') return { ok: true, slots, truncated: false };
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  assert.equal(page.slotGroups.length, 2);
  assert.equal(page.slotGroups[0].rows[0].canBlock, true);
  assert.equal(page.slotDate, view.dateOptions()[0]);

  const openDataset = { status: 'open', courtId: 'c1', hour: 8, range: '08:00-09:00' };
  config.onSlotTap.call(page, { currentTarget: { dataset: openDataset } });
  assert.equal(page.blockModalOpen, true);
  assert.equal(page.blockTarget.hour, 8);
  config.onBlockReasonInput.call(page, { detail: { value: '线下电话预约' } });
  config.onConfirmBlock.call(page);
  await settle();

  const block = e.calls.find(c => c.data && c.data.action === 'blockVenueSlot');
  assert.deepEqual(block.data.data, {
    venueId: 'v1', courtId: 'c1', date: page.slotDate, hour: 8, blockReason: '线下电话预约'
  });
  assert.equal(page.blockModalOpen, false);

  const blockedDataset = { status: 'blocked', courtId: 'c1', hour: 10,
    range: '10:00-11:00', blockReason: '线下电话预约' };
  config.onSlotTap.call(page, { currentTarget: { dataset: blockedDataset } });
  assert.equal(e.modals.length, 1);
  await settle();
  const unblock = e.calls.find(c => c.data && c.data.action === 'unblockVenueSlot');
  assert.deepEqual(unblock.data.data, {
    venueId: 'v1', courtId: 'c1', date: page.slotDate, hour: 10
  });

  const next = view.dateOptions()[1];
  config.onSlotDateChange.call(page, { detail: { value: next } });
  await settle();
  const slotCalls = e.calls.filter(c => c.data && c.data.action === 'getVenueSlots');
  assert.equal(slotCalls.length, 4);
  assert.equal(slotCalls[slotCalls.length - 1].data.data.date, next);
  assert.equal(slotCalls[0].data.data.forOperator, true);
});

test('venue manage displays lock failures without losing the main error state', async () => {
  let failSlot = true;
  const e = env((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [venue] };
    if (data.action === 'listVenueCourts') return { ok: true, venue, courts };
    if (data.action === 'getVenueSlots') return failSlot ? { ok: false, error: 'SLOT_NOT_OPEN' }
      : { ok: true, slots, truncated: false };
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();
  assert.equal(page.slotError, '该时段不可锁场，请刷新后重试');
  assert.equal(page.error, '');

  failSlot = false;
  config.onSlotDateChange.call(page, { detail: { value: view.dateOptions()[1] } });
  await settle();
  assert.equal(page.slotError, '');
  assert.equal(page.slotGroups.length, 2);
});

test('friendlyError maps block and unlock failures', () => {
  assert.equal(api.friendlyError('BLOCK_REASON_REQUIRED'), '请填写锁场原因');
  assert.equal(api.friendlyError('BAD_BLOCK_REASON'), '锁场原因不能超过 200 字');
  assert.equal(api.friendlyError('BAD_HOUR'), '请选择正确的开始小时');
  assert.equal(api.friendlyError('SLOT_NOT_FOUND'), '时段不存在，请刷新后重试');
  assert.equal(api.friendlyError('SLOT_NOT_OPEN'), '该时段不可锁场，请刷新后重试');
  assert.equal(api.friendlyError('SLOT_NOT_BLOCKED'), '该时段未锁场或由他人锁场，不能解锁');
  assert.equal(api.friendlyError('ALREADY_APPLIED_SLOT'), '你已申请过该时段，请等待场地确认');
  assert.equal(api.friendlyError('ALREADY_APPLIED'), '已提交入驻申请或已是场地运营者');
});
