import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const courts = require('../miniprogram/cloudfunctions/api/courts.js');
const view = require('../miniprogram/utils/venue-view.js');
const api = require('../miniprogram/utils/api.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR = 'operator-openid-1';
const OTHER = 'operator-openid-2';
const NOW = new Date();
NOW.setUTCHours(10, 0, 0, 0);
NOW.setUTCDate(NOW.getUTCDate() + 1);
const dayStr = (offset = 0) => {
  const d = new Date(NOW);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const REMOVE = { __remove: true };
const remove = () => REMOVE;

test('pure numbering derives suggested codes and entrance order from existing courts', () => {
  assert.equal(courts.codeForIndex('number', 1), '1');
  assert.equal(courts.codeForIndex('number', 20), '20');
  assert.equal(courts.codeForIndex('letter', 1), 'A');
  assert.equal(courts.codeForIndex('letter', 20), 'T');
  assert.throws(() => courts.codeForIndex('number', 21), /^Error: TOO_MANY_COURTS$/);
  assert.throws(() => courts.codeForIndex('letter', 0), /^Error: BAD_COURT_CODE$/);
  assert.throws(() => courts.codeForIndex('roman', 1), /^Error: BAD_COURT_LABEL_STYLE$/);

  assert.deepEqual(courts.parseCode('number', '2'), { code: '2', index: 2 });
  assert.deepEqual(courts.parseCode('letter', 't'), { code: 'T', index: 20 });
  assert.throws(() => courts.parseCode('number', '0'), /^Error: BAD_COURT_CODE$/);
  assert.throws(() => courts.parseCode('number', '21'), /^Error: BAD_COURT_CODE$/);
  assert.throws(() => courts.parseCode('letter', 'U'), /^Error: BAD_COURT_CODE$/);
  assert.throws(() => courts.parseCode('letter', '1'), /^Error: BAD_COURT_CODE$/);

  assert.equal(courts.defaultCourtName('number', '2'), '2号场');
  assert.equal(courts.defaultCourtName('letter', 'A'), 'A场');

  assert.equal(courts.suggestNextCode([], 'number'), '1');
  assert.equal(courts.suggestNextCode([], 'letter'), 'A');
  assert.equal(courts.suggestNextCode([{ code: '1' }, { code: '3' }], 'number'), '4');
  assert.equal(courts.suggestNextCode([{ code: 'A' }, { code: 'C' }], 'letter'), 'D');
  assert.equal(courts.suggestNextCode([{ code: '19' }], 'number'), '20');
  assert.throws(() => courts.suggestNextCode([{ code: '20' }], 'number'), /^Error: TOO_MANY_COURTS$/);
  assert.throws(() => courts.suggestNextCode([{ code: 'T' }], 'letter'), /^Error: TOO_MANY_COURTS$/);

  assert.equal(courts.nextEntranceOrder([]), 1);
  assert.equal(courts.nextEntranceOrder([{ entranceOrder: 2 }, { entranceOrder: 5 }]), 6);
  assert.deepEqual(courts.sortByEntranceOrder([{ _id: 'b', entranceOrder: 2 }, { _id: 'a', entranceOrder: 1 }])
    .map(c => c._id), ['a', 'b']);
});

test('guard decisions only lock on reserved slots or confirmed reservations in the 8-day window', () => {
  const dates = courts.bookingDates(NOW);
  assert.deepEqual(dates, [0, 1, 2, 3, 4, 5, 6, 7].map(dayStr));

  const slots = [
    { courtId: 'c1', date: dayStr(0), status: 'reserved' },
    { courtId: 'c1', date: dayStr(7), status: 'reserved' },
    { courtId: 'c1', date: dayStr(-1), status: 'reserved' },
    { courtId: 'c1', date: dayStr(8), status: 'reserved' },
    { courtId: 'c1', date: dayStr(1), status: 'blocked' },
    { courtId: 'c1', date: dayStr(1), status: 'open' },
    { courtId: 'c2', date: dayStr(0), status: 'reserved' }
  ];
  const reservations = [
    { courtId: 'c1', date: dayStr(4), status: 'confirmed' },
    { courtId: 'c1', date: dayStr(3), status: 'applied' },
    { courtId: 'c1', date: dayStr(3), status: 'cancelled' },
    { courtId: 'c1', date: dayStr(3), status: 'rejected' },
    { courtId: 'c1', date: dayStr(-9), status: 'confirmed' },
    { courtId: 'c2', date: dayStr(4), status: 'confirmed' }
  ];
  assert.equal(courts.hasBlockingBookings(slots, reservations, 'c1', dates), true);
  assert.equal(courts.hasBlockingBookings(slots, reservations, 'c3', dates), false);
  assert.equal(courts.hasBlockingBookings(
    slots.filter(s => s.status !== 'reserved'),
    reservations.filter(r => r.status !== 'confirmed'), 'c1', dates), false);
});

test('preview formatting pairs physical label only when it differs from the system code', () => {
  assert.equal(courts.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '3号场' }, 'number'),
    '2号场（现场标牌：3号场）');
  assert.equal(view.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '3号场' }, 'number'),
    '2号场（现场标牌：3号场）');
  assert.equal(view.formatCourtLabel({ code: '2', physicalLabel: '3号场' }, 'number'),
    '2号场（现场标牌：3号场）');
  assert.equal(view.formatCourtLabel({ code: 'B', physicalLabel: '5号' }, 'letter'),
    'B场（现场标牌：5号）');
  assert.equal(view.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '2' }, 'number'), '2号场');
  assert.equal(view.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '2号场' }, 'number'), '2号场');
  assert.equal(view.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '  ' }, 'number'), '2号场');
  assert.equal(view.formatCourtLabel({ code: 'A', name: 'A场（近南门）', physicalLabel: '' }, 'letter'),
    'A场（近南门）');
});

function createStore() {
  const store = {
    roles: [{ _id: 'r1', openid: OPERATOR, role: 'venue_operator', status: 'active', venueIds: ['v1'] }],
    venues: [{ _id: 'v1', name: '南城篮球馆', operatorOpenid: OPERATOR, courtLabelStyle: 'number',
      entranceNote: '从南门进入，从左到右依次为 1、2、3 号场', status: 'active' }],
    courts: [], venue_slots: [], venue_reservations: [], admin_logs: []
  };
  let seq = 0;
  const matches = (doc, where) => Object.keys(where).every(k => doc[k] === where[k]);
  const applyUpdate = (doc, data) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && v.__remove) delete doc[k];
      else doc[k] = v;
    }
  };
  const collection = name => {
    const rows = () => (store[name] = store[name] || []);
    const makeChain = (query = { where: {}, limit: 1000 }) => ({
      where(w) { return makeChain(Object.assign({}, query, { where: Object.assign({}, query.where, w) })); },
      orderBy() { return makeChain(query); },
      limit(n) { return makeChain(Object.assign({}, query, { limit: n })); },
      update({ data }) {
        const found = rows().filter(r => matches(r, query.where));
        found.forEach(r => applyUpdate(r, data));
        return Promise.resolve({ stats: { updated: found.length } });
      },
      remove() {
        const before = rows().length;
        store[name] = rows().filter(r => !matches(r, query.where));
        return Promise.resolve({ stats: { removed: before - rows().length } });
      },
      get() {
        return Promise.resolve({ data: rows().filter(r => matches(r, query.where)).slice(0, query.limit)
          .map(r => Object.assign({}, r)) });
      },
      add({ data }) {
        const doc = Object.assign({ _id: 'c-' + (++seq) }, data);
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
          },
          remove() {
            const idx = rows().findIndex(r => r._id === id);
            if (idx >= 0) rows().splice(idx, 1);
            return Promise.resolve({ stats: { removed: idx >= 0 ? 1 : 0 } });
          }
        };
      }
    });
    return makeChain();
  };
  const stub = {
    init() {},
    DYNAMIC_CURRENT_ENV: 'env',
    getWXContext() { return { OPENID: context.openid }; },
    database() {
      return {
        command: commandStub({ remove }),
        createCollection() { return Promise.resolve(); },
        collection
      };
    }
  };
  const context = { openid: OPERATOR };
  const originalLoad = Module._load;
  Module._load = function (request) {
    if (request === 'wx-server-sdk') return stub;
    return originalLoad.apply(this, arguments);
  };
  const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
  delete require.cache[apiPath];
  require(apiPath);
  Module._load = originalLoad;
  return {
    store,
    call(action, data, openid = OPERATOR) {
      context.openid = openid;
      return require(apiPath).main({ action, data: data || {} });
    }
  };
}

test('addCourt suggests max code plus one, enforces venue ownership and 20-court limit', async () => {
  const db = createStore();
  const forbidden = await db.call('addCourt', { venueId: 'v1' }, OTHER);
  assert.equal(forbidden.error, 'NOT_VENUE_OPERATOR');
  assert.equal(db.store.courts.length, 0);

  const first = await db.call('addCourt', { venueId: 'v1' });
  assert.equal(first.ok, true, first.error);
  assert.equal(first.court.code, '1');
  assert.equal(first.court.name, '1号场');
  assert.equal(first.court.entranceOrder, 1);
  assert.equal(first.court.status, 'active');

  const second = await db.call('addCourt', { venueId: 'v1', physicalLabel: '现场 4 号' });
  assert.equal(second.court.code, '2');
  assert.equal(second.court.entranceOrder, 2);
  assert.equal(second.court.physicalLabel, '现场 4 号');

  db.store.courts = Array.from({ length: 20 }, (_, i) => ({
    _id: 'old-' + i, venueId: 'v1', code: String(i + 1), entranceOrder: i + 1, status: 'active'
  }));
  const overflow = await db.call('addCourt', { venueId: 'v1' });
  assert.equal(overflow.error, 'TOO_MANY_COURTS');
});

test('addCourt and updateCourt enforce per-venue code uniqueness and do not recycle deleted codes', async () => {
  const db = createStore();
  await db.call('addCourt', { venueId: 'v1' });
  await db.call('addCourt', { venueId: 'v1' });
  await db.call('addCourt', { venueId: 'v1' });
  const duplicate = await db.call('addCourt', { venueId: 'v1', code: '1' });
  assert.equal(duplicate.error, 'DUPLICATE_COURT_CODE');

  const deleted = await db.call('deleteCourt', { courtId: db.store.courts[1]._id });
  assert.equal(deleted.ok, true, deleted.error);
  assert.deepEqual(db.store.courts.map(c => c.code), ['1', '3']);
  const recycled = await db.call('addCourt', { venueId: 'v1' });
  assert.equal(recycled.court.code, '4');
  assert.equal(recycled.court.entranceOrder, 4);

  const conflict = await db.call('updateCourt', { courtId: db.store.courts[0]._id, code: '4' });
  assert.equal(conflict.error, 'DUPLICATE_COURT_CODE');
});

test('code modification and deletion check reserved slots and confirmed reservations', async () => {
  const db = createStore();
  await db.call('addCourt', { venueId: 'v1' });
  const court = db.store.courts[0];
  db.store.venue_slots.push({ _id: 's1', venueId: 'v1', courtId: court._id,
    date: dayStr(0), hour: 10, status: 'reserved' });
  const locked = await db.call('updateCourt', { courtId: court._id, code: '5' });
  assert.equal(locked.error, 'COURT_NUMBER_LOCKED');
  assert.equal(court.code, '1');
  const cannotDelete = await db.call('deleteCourt', { courtId: court._id });
  assert.equal(cannotDelete.error, 'COURT_HAS_RESERVATIONS');

  const editable = await db.call('updateCourt', { courtId: court._id, physicalLabel: '现场 3 号', entranceOrder: 4 });
  assert.equal(editable.ok, true, editable.error);
  assert.equal(court.physicalLabel, '现场 3 号');
  assert.equal(court.code, '1');

  db.store.venue_slots = [];
  db.store.venue_reservations.push({ _id: 'r1', venueId: 'v1', courtId: court._id,
    date: '2027-01-01', status: 'confirmed' });
  assert.equal((await db.call('updateCourt', { courtId: court._id, code: '5' })).error, 'COURT_NUMBER_LOCKED');
  assert.equal((await db.call('deleteCourt', { courtId: court._id })).error, 'COURT_HAS_RESERVATIONS');

  db.store.venue_reservations[0].status = 'applied';
  assert.equal((await db.call('updateCourt', { courtId: court._id, code: '5' })).ok, true);
  assert.equal(court.code, '5');
  assert.equal(court.name, '5号场');
  assert.equal((await db.call('deleteCourt', { courtId: court._id })).ok, true);
  assert.equal(db.store.courts.length, 0);
});

test('reorderCourts and setCourtStatus maintain entranceOrder and status with ownership checks', async () => {
  const db = createStore();
  const a = (await db.call('addCourt', { venueId: 'v1' })).court;
  const b = (await db.call('addCourt', { venueId: 'v1' })).court;
  const c = (await db.call('addCourt', { venueId: 'v1' })).court;
  const reordered = await db.call('reorderCourts', {
    venueId: 'v1',
    orders: [{ courtId: c._id, entranceOrder: 1 }, { courtId: a._id, entranceOrder: 2 }, { courtId: b._id, entranceOrder: 3 }]
  });
  assert.equal(reordered.ok, true, reordered.error);
  assert.deepEqual(reordered.courts.map(x => x._id), [c._id, a._id, b._id]);
  assert.deepEqual(reordered.courts.map(x => x.entranceOrder), [1, 2, 3]);
  assert.equal((await db.call('reorderCourts', { venueId: 'v1', orders: [] }, OTHER)).error, 'NOT_VENUE_OPERATOR');

  const disabled = await db.call('setCourtStatus', { courtId: b._id, status: 'disabled' });
  assert.equal(disabled.ok, true, disabled.error);
  assert.equal(disabled.court.status, 'disabled');
  const enabled = await db.call('setCourtStatus', { courtId: b._id, status: 'active' }, ADMIN);
  assert.equal(enabled.ok, true, enabled.error);
  assert.equal(enabled.court.status, 'active');
  assert.equal((await db.call('setCourtStatus', { courtId: b._id, status: 'paused' })).error, 'BAD_COURT_STATUS');
});

test('client friendlyError maps court management failures', async () => {
  let error = 'REQUEST_FAILED';
  global.wx = { cloud: { callFunction() { return Promise.resolve({ result: { ok: false, error } }); } } };
  for (const [code, expected] of [
    ['TOO_MANY_COURTS', '每个场馆最多添加 20 个场地'],
    ['DUPLICATE_COURT_CODE', '同一场馆内场地编号不能重复'],
    ['COURT_NUMBER_LOCKED', '该场地已有预约，暂不能调整编号，请先处理预约'],
    ['COURT_HAS_RESERVATIONS', '该场地已有预约，不能删除'],
    ['NOT_VENUE_OPERATOR', '只能管理自己负责的场馆'],
    ['BAD_COURT_CODE', '场地编号格式不正确'],
    ['BAD_COURT_TYPE', '请选择全场或半场'],
    ['BAD_ORDERS', '入口视角顺序不正确，请重新调整']
  ]) {
    error = code;
    await assert.rejects(() => api.call('addCourt', {}), err => err.message === expected);
  }
  delete global.wx;
});
