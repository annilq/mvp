import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const v = require('../miniprogram/cloudfunctions/api/venues.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR = 'operator-openid-1';
const PLAYER = 'player-openid-1';
const NOW = new Date('2026-12-29T10:00:00Z');
const REMOVE = { __remove: true };
const remove = () => REMOVE;

const photo = (i = 0) => `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${OPERATOR}-1700000000000-${i}.jpg`;
const layout = () => `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venue-layout/${OPERATOR}-1700000000000-0.jpg`;

const validInput = () => ({
  name: '南城篮球馆',
  operatorContact: '张三',
  contactPhone: '13800138000',
  contactWechat: 'zs-basketball',
  photoIds: [photo(0), photo(1)],
  layoutPhotoId: layout(),
  location: { address: '南城区体育路 1 号', name: '南城体育馆', latitude: 23.02, longitude: 113.75 },
  openRules: [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }],
  closedDates: ['2027-01-01'],
  description: '室内木地板',
  notices: '请穿运动鞋',
  priceHint: '80 元/小时',
  bookingNote: '提前电话确认',
  parkingNote: '门口有停车位',
  courtLabelStyle: 'number',
  entranceNote: '从南门进入，从左到右依次为 1、2、3、4 号场',
  firstCourtPhysicalLabel: '现场 A 场'
});

test('split fields routes display fields to pendingUpdate only for active venues', () => {
  const input = {
    name: '新名字', priceHint: '100 元', bookingNote: '线上预约', parkingNote: '地下车库',
    openRules: [{ weekdays: [6, 7], start: '09:00', end: '21:00' }],
    closedDates: ['2027-02-01'],
    photoIds: [photo(0)], layoutPhotoId: '', operatorContact: '李四',
    contactPhone: '13900139000', contactWechat: 'lisi', description: '新介绍',
    notices: '新须知', entranceNote: '新入口说明', operatorOpenid: 'hacker', status: 'active'
  };
  const active = v.splitFields(input, 'active', {}, OPERATOR);
  assert.deepEqual(Object.keys(active.direct).sort(),
    ['bookingNote', 'closedDates', 'name', 'openRules', 'parkingNote', 'priceHint']);
  assert.deepEqual(Object.keys(active.pending).sort(),
    ['contactPhone', 'contactWechat', 'description', 'entranceNote', 'notices', 'operatorContact', 'photoIds']);
  assert.deepEqual(active.pendingRemove, ['layoutPhotoId']);
  assert.deepEqual(active.remove, []);

  const pending = v.splitFields(input, 'pending', {}, OPERATOR);
  assert.deepEqual(pending.pending, {});
  assert.deepEqual(pending.pendingRemove, []);
  assert.deepEqual(pending.remove, ['layoutPhotoId', 'pendingUpdate']);
  assert.equal(pending.direct.name, '新名字');
  assert.equal(pending.direct.entranceNote, '新入口说明');
  assert.equal('operatorOpenid' in pending.direct, false);
  assert.equal('status' in pending.direct, false);

  const disabled = v.splitFields(input, 'disabled', {}, OPERATOR);
  assert.deepEqual(disabled.pending, {});
  assert.deepEqual(disabled.remove, ['layoutPhotoId', 'pendingUpdate']);
});

test('split fields validates lengths, contacts, photos, location, rules and dates', () => {
  const input = validInput();
  const split = (patch, status = 'pending', current = {}) => v.splitFields(Object.assign({}, input, patch), status, current, OPERATOR);
  assert.throws(() => split({ name: ' ' }), /^Error: BAD_VENUE_NAME$/);
  assert.throws(() => split({ name: '字'.repeat(41) }), /^Error: BAD_VENUE_NAME$/);
  assert.throws(() => split({ operatorContact: '' }), /^Error: BAD_CONTACT$/);
  assert.throws(() => split({ contactPhone: '', contactWechat: '' }), /^Error: BAD_CONTACT$/);
  assert.throws(() => split({ contactPhone: '123' }), /^Error: BAD_PHONE$/);
  assert.throws(() => split({ photoIds: [] }), /^Error: BAD_PHOTO$/);
  assert.throws(() => v.splitFields(Object.assign({}, input,
    { photoIds: Array.from({ length: 6 }, (_, i) => photo(i)) }), 'pending', {}, OPERATOR), /^Error: TOO_MANY_PHOTOS$/);
  assert.throws(() => split({ photoIds: [photo(0).replace(OPERATOR, 'someone-else')] }), /^Error: BAD_PHOTO$/);
  assert.throws(() => split({ layoutPhotoId: photo(0) }), /^Error: BAD_PHOTO$/);
  assert.throws(() => split({ location: { address: '缺坐标', latitude: 23.02 } }), /^Error: BAD_LOCATION$/);
  assert.throws(() => split({ location: { address: ' '.repeat(121) } }), /^Error: BAD_LOCATION$/);
  assert.throws(() => split({ openRules: [] }), /^Error: BAD_OPEN_RULES$/);
  assert.throws(() => split({ openRules: [{ weekdays: [8], start: '08:00', end: '22:00' }] }), /^Error: BAD_OPEN_RULES$/);
  assert.throws(() => split({ openRules: [{ weekdays: [1], start: '22:00', end: '08:00' }] }), /^Error: BAD_OPEN_RULES$/);
  assert.throws(() => split({ closedDates: ['2027-13-01'] }), /^Error: BAD_DATE$/);
  assert.throws(() => split({ entranceNote: '' }), /^Error: BAD_ENTRANCE_NOTE$/);
  assert.throws(() => split({ notices: '字'.repeat(501) }), /^Error: BAD_VENUE_DETAIL$/);
  assert.throws(() => v.buildCreateDoc(Object.assign({}, input, { courtLabelStyle: 'roman' }), OPERATOR, NOW),
    /^Error: BAD_COURT_LABEL_STYLE$/);
});

test('buildCreateDoc creates pending venue bound to caller and normalized fields', () => {
  const out = v.buildCreateDoc(validInput(), OPERATOR, NOW);
  assert.equal(out.venue.status, 'pending');
  assert.equal(out.venue.source, 'operator_created');
  assert.equal(out.venue.operatorOpenid, OPERATOR);
  assert.equal(out.venue.claimStatus, 'claimed');
  assert.equal(out.venue.claimedBy, OPERATOR);
  assert.equal(out.venue.name, '南城篮球馆');
  assert.deepEqual(out.venue.photoIds, [photo(0), photo(1)]);
  assert.equal(out.venue.layoutPhotoId, layout());
  assert.equal(out.venue.entranceNote, '从南门进入，从左到右依次为 1、2、3、4 号场');
  assert.equal(out.venue.courtLabelStyle, 'number');
  assert.equal('pendingUpdate' in out.venue, false);
  assert.equal('firstCourtPhysicalLabel' in out.venue, false);
  assert.equal(out.court.code, '1');
  assert.equal(out.court.name, '1号场');
  assert.equal(out.court.physicalLabel, '现场 A 场');
});

test('first court name is strictly derived from code and ignores firstCourtName', () => {
  const numberCourt = v.buildFirstCourt('number', {}, NOW);
  assert.equal(numberCourt.code, '1');
  assert.equal(numberCourt.name, '1号场');
  assert.equal(numberCourt.entranceOrder, 1);
  assert.equal(numberCourt.courtType, 'full');
  assert.equal(numberCourt.status, 'active');
  assert.equal('physicalLabel' in numberCourt, false);

  const letterCourt = v.buildFirstCourt('letter', { firstCourtName: 'A场（近南门）', firstCourtPhysicalLabel: '3号' }, NOW);
  assert.equal(letterCourt.code, 'A');
  assert.equal(letterCourt.name, 'A场');
  assert.equal(letterCourt.physicalLabel, '3号');

  assert.throws(() => v.buildFirstCourt('roman', {}, NOW), /^Error: BAD_COURT_LABEL_STYLE$/);
  assert.throws(() => v.buildFirstCourt('number', { firstCourtPhysicalLabel: '字'.repeat(31) }, NOW), /^Error: BAD_PHYSICAL_LABEL$/);
  const doc = v.buildCreateDoc({
    name: '测试馆', operatorContact: '张三', location: { address: '体育路 1 号', latitude: 23.0, longitude: 113.0 },
    openRules: [{ weekdays: [1], start: '08:00', end: '22:00' }], entranceNote: '入口说明',
    courtLabelStyle: 'letter', firstCourtName: '自定义名'
  }, 'o-1', NOW);
  assert.equal(doc.court.name, 'A场');
});

test('review decisions merge pendingUpdate on approve and clear it with remove()', () => {
  const pendingVenue = {
    _id: 'v1', status: 'pending', reviewReason: '上次拒绝',
    name: '旧名字', photoIds: [photo(0)]
  };
  const approvePending = v.buildReviewDecision(pendingVenue, { action: 'approve' }, NOW, remove);
  assert.equal(approvePending.set.status, 'active');
  assert.equal('name' in approvePending.set, false);
  assert.deepEqual(approvePending.remove.slice().sort(), ['pendingUpdate', 'reviewReason']);

  const rejectPending = v.buildReviewDecision(pendingVenue, { action: 'reject', reason: '照片模糊' }, NOW, remove);
  assert.equal(rejectPending.set.status, 'disabled');
  assert.equal(rejectPending.set.reviewReason, '照片模糊');
  assert.deepEqual(rejectPending.remove, ['pendingUpdate']);
  assert.throws(() => v.buildReviewDecision(pendingVenue, { action: 'reject', reason: '  ' }, NOW, remove),
    /^Error: REJECT_REASON_REQUIRED$/);

  const activeVenue = {
    _id: 'v1', status: 'active', name: '旧名字', photoIds: [photo(0)], layoutPhotoId: layout(),
    pendingUpdate: { photoIds: [photo(1)], layoutPhotoId: '', entranceNote: '新入口说明' }
  };
  const approvePendingUpdate = v.buildReviewDecision(activeVenue, { action: 'approve' }, NOW, remove);
  assert.equal(approvePendingUpdate.set.status, 'active');
  assert.deepEqual(approvePendingUpdate.set.photoIds, [photo(1)]);
  assert.equal(approvePendingUpdate.set.entranceNote, '新入口说明');
  assert.equal('layoutPhotoId' in approvePendingUpdate.set, false);
  assert.deepEqual(approvePendingUpdate.remove.slice().sort(), ['layoutPhotoId', 'pendingUpdate']);
  assert.equal(approvePendingUpdate.remove.filter(k => k === 'pendingUpdate').length, 1);

  const rejectPendingUpdate = v.buildReviewDecision(activeVenue, { action: 'reject', reason: '示意图不清晰' }, NOW, remove);
  assert.equal(rejectPendingUpdate.set.status, 'active');
  assert.equal(rejectPendingUpdate.set.reviewReason, '示意图不清晰');
  assert.equal('photoIds' in rejectPendingUpdate.set, false);
  assert.deepEqual(rejectPendingUpdate.remove, ['pendingUpdate']);
  assert.throws(() => v.buildReviewDecision(activeVenue, { action: 'unknown' }, NOW, remove), /^Error: BAD_REVIEW_ACTION$/);
});

test('buildUpdateData keeps active display changes in pendingUpdate until review', () => {
  const active = { _id: 'v1', status: 'active', photoIds: [photo(0)], name: '旧名字' };
  const patch = v.buildUpdateData({ photoIds: [photo(1)], layoutPhotoId: '', name: '直接生效' }, active, NOW, remove, OPERATOR);
  assert.equal(patch.name, '直接生效');
  assert.deepEqual(patch.pendingUpdate.photoIds, [photo(1)]);
  assert.equal(patch.pendingUpdate.layoutPhotoId, '');
  assert.equal('photoIds' in patch, false);

  const merged = v.buildUpdateData({ description: '补充介绍' },
    Object.assign({}, active, { pendingUpdate: { entranceNote: '待审入口' } }), NOW, remove, OPERATOR);
  assert.equal(merged.pendingUpdate.entranceNote, '待审入口');
  assert.equal(merged.pendingUpdate.description, '补充介绍');
  assert.equal(v.publicVenue(Object.assign({}, active, { pendingUpdate: merged.pendingUpdate, reviewReason: 'x' })).pendingUpdate, undefined);
});

test('resubmit decision returns disabled venue to pending and clears reason', () => {
  const disabled = { _id: 'v1', status: 'disabled', reviewReason: '照片模糊', pendingUpdate: { description: 'x' } };
  const out = v.buildResubmitData(disabled, NOW, remove);
  assert.equal(out.set.status, 'pending');
  assert.deepEqual(out.remove, ['reviewReason', 'pendingUpdate']);
  assert.throws(() => v.buildResubmitData({ status: 'active' }, NOW, remove), /^Error: VENUE_NOT_RESUBMITTABLE$/);
});

const RESET = { __remove: true };
const store = {};
const context = { OPENID: PLAYER };
let seq = 0;

function matches(doc, where) {
  return matchWhere(doc, where);
}

function applyUpdate(doc, data) {
  for (const [k, val] of Object.entries(data)) {
    if (val && val.__remove) delete doc[k];
    else doc[k] = val;
  }
}

function collection(name) {
  const rows = () => (store[name] = store[name] || []);
  const makeChain = (where = {}, limit = 1000, order = null) => ({
    where(w) { return makeChain(Object.assign({}, where, w), limit, order); },
    orderBy(field, dir) { return makeChain(where, limit, { field, dir }); },
    limit(n) { return makeChain(where, n, order); },
    get() {
      let found = rows().filter(r => matches(r, where));
      if (order) {
        const { field, dir } = order;
        found = found.slice().sort((a, b) => dir === 'desc'
          ? String(b[field] || '').localeCompare(String(a[field] || ''))
          : String(a[field] || '').localeCompare(String(b[field] || '')));
      }
      return Promise.resolve({ data: found.slice(0, limit).map(r => Object.assign({}, r)) });
    },
    add({ data }) {
      const doc = Object.assign({ _id: 'id-' + (++seq) }, data);
      rows().push(doc);
      return Promise.resolve({ _id: doc._id });
    },
    doc(id) {
      return {
        get() {
          const found = rows().find(r => r._id === id);
          return Promise.resolve({ data: found ? Object.assign({}, found) : null });
        },
        update({ data }) {
          const found = rows().find(r => r._id === id);
          if (found) applyUpdate(found, data);
          return Promise.resolve({ stats: { updated: found ? 1 : 0 } });
        }
      };
    },
    update({ data }) {
      const found = rows().filter(r => matches(r, where));
      found.forEach(r => applyUpdate(r, data));
      return Promise.resolve({ stats: { updated: found.length } });
    }
  });
  return makeChain();
}

const stub = {
  init() {},
  DYNAMIC_CURRENT_ENV: 'env',
  getWXContext() { return Object.assign({}, context); },
  database() {
    return {
      command: commandStub({ remove: () => RESET }),
      createCollection(name) { store[name] = store[name] || []; return Promise.resolve(); },
      collection
    };
  }
};

const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return stub;
  return originalLoad.apply(this, arguments);
};
require(apiPath);
Module._load = originalLoad;
const main = require(apiPath).main;

function call(action, data, openid) {
  context.OPENID = openid;
  return main({ action, data: data || {} });
}

test('venue lifecycle through the api dispatcher', async () => {
  for (const k of Object.keys(store)) delete store[k];
  seq = 0;
  store.roles = [
    { _id: 'role-1', openid: OPERATOR, role: 'venue_operator', status: 'active', venueIds: [] },
    { _id: 'role-2', openid: 'operator-openid-2', role: 'venue_operator', status: 'active', venueIds: [] }
  ];

  const forbidden = await call('createVenue', validInput(), PLAYER);
  assert.equal(forbidden.error, 'NOT_VENUE_OPERATOR');

  const created = await call('createVenue', validInput(), OPERATOR);
  assert.equal(created.ok, true, created.error);
  assert.equal(created.venue.status, 'pending');
  assert.equal(created.court.code, '1');
  assert.equal(created.court.name, '1号场');
  assert.equal(created.court.venueId, created.venue._id);
  assert.equal(store.venues.length, 1);
  assert.equal(store.courts.length, 1);
  assert.deepEqual(store.roles[0].venueIds, [created.venue._id]);

  const venueId = created.venue._id;
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 0);
  const detailHidden = await call('getVenueDetail', { venueId }, PLAYER);
  assert.equal(detailHidden.error, 'VENUE_NOT_FOUND');

  const badReviewer = await call('reviewVenue', { venueId, action: 'approve' }, OPERATOR);
  assert.equal(badReviewer.error, 'NOT_OPERATOR');
  const approved = await call('reviewVenue', { venueId, action: 'approve' }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.venue.status, 'active');
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 1);

  const otherOperator = await call('updateVenue', { venueId, description: '越权修改' }, 'operator-openid-2');
  assert.equal(otherOperator.error, 'NOT_VENUE_OPERATOR');

  const updated = await call('updateVenue', {
    venueId, name: '直接名称', photoIds: [photo(2)], layoutPhotoId: '', description: '新介绍'
  }, OPERATOR);
  assert.equal(updated.ok, true, updated.error);
  assert.equal(updated.venue.name, '直接名称');
  assert.equal(updated.venue.photoIds[0], photo(0));
  assert.deepEqual(updated.venue.pendingUpdate.photoIds, [photo(2)]);
  assert.equal(updated.venue.pendingUpdate.layoutPhotoId, '');

  const playerView = await call('getVenueDetail', { venueId }, PLAYER);
  assert.equal(playerView.ok, true, playerView.error);
  assert.equal(playerView.venue.photoIds[0], photo(0));
  assert.equal(playerView.venue.layoutPhotoId, layout());
  assert.equal('pendingUpdate' in playerView.venue, false);
  assert.deepEqual(playerView.courts.map(c => c.code), ['1']);

  const approveChange = await call('reviewVenue', { venueId, action: 'approve' }, ADMIN);
  assert.equal(approveChange.ok, true, approveChange.error);
  assert.equal(approveChange.venue.photoIds[0], photo(2));
  assert.equal('pendingUpdate' in approveChange.venue, false);
  assert.equal('layoutPhotoId' in approveChange.venue, false);
  assert.equal((await call('getVenueDetail', { venueId }, PLAYER)).venue.photoIds[0], photo(2));

  const updatedAgain = await call('updateVenue', { venueId, entranceNote: '模糊的入口说明' }, OPERATOR);
  assert.equal(updatedAgain.venue.pendingUpdate.entranceNote, '模糊的入口说明');
  const rejectedChange = await call('reviewVenue', { venueId, action: 'reject', reason: '说明不够具体' }, ADMIN);
  assert.equal(rejectedChange.ok, true, rejectedChange.error);
  assert.equal(rejectedChange.venue.status, 'active');
  assert.equal('pendingUpdate' in rejectedChange.venue, false);
  assert.equal(rejectedChange.venue.reviewReason, '说明不够具体');
  assert.equal((await call('getVenueDetail', { venueId }, PLAYER)).venue.entranceNote, '从南门进入，从左到右依次为 1、2、3、4 号场');

  const reviewList = await call('listVenues', { review: true }, ADMIN);
  assert.equal(reviewList.ok, true, reviewList.error);
  assert.equal(reviewList.venues.length, 1);
  assert.equal((await call('listVenues', { review: true }, PLAYER)).error, 'NOT_OPERATOR');

  const rejectedVenue = await call('reviewVenue', { venueId, action: 'reject', reason: '资料不实' }, ADMIN);
  assert.equal(rejectedVenue.venue.status, 'active');
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 1);

  const second = await call('createVenue', Object.assign({}, validInput(), { courtLabelStyle: 'letter', name: '东区球馆' }), OPERATOR);
  assert.equal(second.ok, true, second.error);
  assert.equal(second.court.code, 'A');
  assert.equal(second.court.name, 'A场');
  assert.deepEqual(store.roles[0].venueIds, [venueId, second.venue._id]);
  const rejectedNew = await call('reviewVenue', { venueId: second.venue._id, action: 'reject', reason: '照片不清晰' }, ADMIN);
  assert.equal(rejectedNew.venue.status, 'disabled');
  assert.equal(rejectedNew.venue.reviewReason, '照片不清晰');
  const resubmitted = await call('resubmitVenue', { venueId: second.venue._id }, OPERATOR);
  assert.equal(resubmitted.ok, true, resubmitted.error);
  assert.equal(resubmitted.venue.status, 'pending');
  assert.equal('reviewReason' in resubmitted.venue, false);
  const approvedAfterResubmit = await call('reviewVenue', { venueId: second.venue._id, action: 'approve' }, ADMIN);
  assert.equal(approvedAfterResubmit.venue.status, 'active');
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 2);
  assert.equal((await call('listVenues', { review: true }, OPERATOR)).venues.length, 2);
  assert.equal((await call('listVenues', { review: true }, 'operator-openid-2')).venues.length, 0);
});

test('listVenues scopes per-card openSlotCount to the requested date and venue edit drops firstCourtName', async () => {
  for (const k of Object.keys(store)) delete store[k];
  seq = 0;
  const pad = n => String(n).padStart(2, '0');
  const dayText = offset => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  const openDate = dayText(2);
  const closedDate = dayText(3);
  store.venues = [{
    _id: 'v-date', name: '日期馆', status: 'active', operatorOpenid: OPERATOR,
    courtLabelStyle: 'number',
    openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '12:00' }],
    closedDates: [closedDate]
  }];
  store.courts = [{
    _id: 'c-date', venueId: 'v-date', code: '1', name: '1号场',
    entranceOrder: 1, status: 'active'
  }];
  store.venue_slots = [];
  store.venue_reservations = [];
  store.admin_logs = [];
  store.roles = [];

  const open = await call('listVenues', { date: openDate }, PLAYER);
  assert.equal(open.ok, true, open.error);
  assert.equal(open.venues[0].activeCourtCount, 1);
  assert.equal(open.venues[0].openSlotCount, 4);

  const blocked = await call('blockVenueSlot', {
    venueId: 'v-date', courtId: 'c-date', date: openDate, hour: 9, blockReason: '维护'
  }, ADMIN);
  assert.equal(blocked.ok, true, blocked.error);
  const afterBlock = await call('listVenues', { date: openDate }, PLAYER);
  assert.equal(afterBlock.venues[0].openSlotCount, 3);

  const closed = await call('listVenues', { date: closedDate }, PLAYER);
  assert.equal(closed.venues[0].openSlotCount, 0);

  const editJs = fs.readFileSync(require.resolve('../miniprogram/pages/admin/venue-edit/venue-edit.js'), 'utf8');
  const editWxml = fs.readFileSync(require.resolve('../miniprogram/pages/admin/venue-edit/venue-edit.wxml'), 'utf8');
  const editWxss = fs.readFileSync(require.resolve('../miniprogram/pages/admin/venue-edit/venue-edit.wxss'), 'utf8');
  assert.equal(editJs.includes('firstCourtName'), false);
  assert.equal(editWxml.includes('firstCourtName'), false);
  const photoDel = /\.photo-del\s*\{[^}]*\}/.exec(editWxss);
  assert.ok(photoDel);
  assert.match(photoDel[0], /min-width:\s*88rpx/);
  assert.match(photoDel[0], /min-height:\s*88rpx/);
});
