import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const reservations = require('../miniprogram/cloudfunctions/api/reservations.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR = 'operator-openid-1';
const PLAYER = 'player-openid-1';
const OTHER = 'player-openid-2';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function baseDoc(date, hours = [9, 10]) {
  const pad = n => String(n).padStart(2, '0');
  return {
    _id: 'res-1',
    venueId: 'v1',
    courtId: 'c1',
    date,
    start: pad(hours[0]) + ':00',
    end: pad(hours[hours.length - 1] + 1) + ':00',
    slotIds: hours.map(h => 'c1_' + date + '_' + h),
    status: 'applied',
    creatorOpenid: PLAYER,
    organizerName: '张三',
    contactPhone: '13800138000',
    note: '',
    createdAt: new Date(0)
  };
}

test('normalizeApplication validates phone, organizer, contiguous hours and date boundaries', () => {
  const date = dateOffset(1);
  const input = {
    venueId: 'v1', courtId: 'c1', date, hours: ['9', 10],
    organizerName: '张三', contactPhone: '13800138000', note: '凑四人'
  };
  const doc = reservations.normalizeApplication(input);
  assert.equal(doc.venueId, 'v1');
  assert.equal(doc.courtId, 'c1');
  assert.equal(doc.date, date);
  assert.deepEqual(doc.slotIds, ['c1_' + date + '_9', 'c1_' + date + '_10']);
  assert.equal(doc.start, '09:00');
  assert.equal(doc.end, '11:00');
  assert.equal(doc.status, 'applied');
  assert.equal(doc.organizerName, '张三');
  assert.equal(doc.contactPhone, '13800138000');
  assert.equal(doc.note, '凑四人');
  assert.equal(doc.payStatus, 'none');
  assert.equal(doc.amount, 0);
  assert.equal('reservationId' in doc, false);

  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { contactPhone: '1380013800' })), /^Error: BAD_PHONE$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { contactPhone: '23800138000' })), /^Error: BAD_PHONE$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { organizerName: '  ' })), /^Error: BAD_ORGANIZER_NAME$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { hours: [9, 11] })), /^Error: BAD_HOURS$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { hours: [] })), /^Error: BAD_HOURS$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { hours: [9, 9] })), /^Error: BAD_HOURS$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { hours: [24] })), /^Error: BAD_HOURS$/);
  assert.throws(() => reservations.normalizeApplication(Object.assign({}, input, { date: '2027-02-29' })), /^Error: BAD_DATE$/);
});

test('pure transitions order slots by hour, converge on repeated confirm and require reject reason', () => {
  const now = new Date('2026-12-29T01:00:00Z');
  const date = dateOffset(1);
  const applied = baseDoc(date, [10, 9]);
  const confirm = reservations.confirmDecision(applied, now);
  assert.equal(confirm.converged, false);
  assert.deepEqual(confirm.slotIds, ['c1_' + date + '_9', 'c1_' + date + '_10']);
  assert.equal(confirm.patch.status, 'confirmed');
  assert.deepEqual(confirm.patch.confirmedAt, now);

  const confirmed = Object.assign({}, applied, { status: 'confirmed', confirmedAt: now });
  assert.equal(reservations.confirmDecision(confirmed, now).converged, true);
  assert.throws(() => reservations.confirmDecision(Object.assign({}, applied, { status: 'rejected' }), now),
    /^Error: RESERVATION_NOT_APPLIED$/);

  assert.throws(() => reservations.rejectDecision(applied, '', now), /^Error: REJECT_REASON_REQUIRED$/);
  assert.throws(() => reservations.rejectDecision(applied, '   ', now), /^Error: REJECT_REASON_REQUIRED$/);
  const reject = reservations.rejectDecision(applied, ' 时段冲突 ', now);
  assert.equal(reject.converged, false);
  assert.equal(reject.patch.status, 'rejected');
  assert.equal(reject.patch.rejectReason, '时段冲突');
  assert.equal(reservations.rejectDecision(Object.assign({}, applied, { status: 'rejected' }), '重复拒绝', now).converged, true);
  assert.throws(() => reservations.rejectDecision(confirmed, '已经确认', now), /^Error: RESERVATION_NOT_APPLIED$/);
});

test('pendingAppliedCount derives unexpired applied applications without mutating status', () => {
  const now = new Date(2026, 11, 29, 10, 30);
  const rows = [
    Object.assign(baseDoc('2026-12-29', [11, 12]), { _id: 'r1' }),
    Object.assign(baseDoc('2026-12-29', [9, 10]), { _id: 'r2' }),
    Object.assign(baseDoc('2026-12-30', [9]), { _id: 'r3', status: 'confirmed' }),
    Object.assign(baseDoc('2026-12-30', [10]), { _id: 'r4', status: 'rejected' })
  ];
  assert.equal(reservations.isPendingApplied(rows[0], now), true);
  assert.equal(reservations.isPendingApplied(rows[1], now), false);
  assert.equal(reservations.pendingAppliedCount(rows, now), 1);
  assert.equal(rows[1].status, 'applied');
});

function createStore() {
  const store = {
    players: [{ _id: 'p1', openid: PLAYER }, { _id: 'p2', openid: OTHER },
      { _id: 'p3', openid: OPERATOR }, { _id: 'p4', openid: 'operator-openid-2' },
      { _id: 'p5', openid: 'player-openid-3' }],
    roles: [
      { _id: 'r1', openid: OPERATOR, role: 'venue_operator', status: 'active', venueIds: ['v1'] },
      { _id: 'r2', openid: 'operator-openid-2', role: 'venue_operator', status: 'active', venueIds: ['v2'] }
    ],
    venues: [], courts: [], venue_slots: [], venue_reservations: [], admin_logs: []
  };
  let seq = 0;
  const matches = (doc, where) => Object.keys(where).every(k => {
    const expect = where[k];
    if (expect && expect.__in) return expect.values.includes(doc[k]);
    return doc[k] === expect;
  });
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
        const doc = Object.assign({ _id: 'auto-' + (++seq) }, data);
        if (doc._id && rows().some(r => r._id === doc._id)) {
          return Promise.reject(new Error('duplicate _id'));
        }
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
      }
    });
    return makeChain();
  };
  const context = { openid: ADMIN };
  const stub = {
    init() {},
    DYNAMIC_CURRENT_ENV: 'env',
    getWXContext() { return { OPENID: context.openid }; },
    database() {
      return {
        command: commandStub({ remove, in: values => ({ __in: true, values }) }),
        createCollection() { return Promise.resolve(); },
        collection
      };
    }
  };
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
    call(action, data, openid = ADMIN) {
      context.openid = openid;
      return require(apiPath).main({ action, data: data || {} });
    }
  };
}

function baseVenue(id = 'v1') {
  return {
    _id: id, name: '南城篮球馆', status: 'active', operatorOpenid: OPERATOR,
    courtLabelStyle: 'number', entranceNote: '从南门进入，从左到右依次为 1、2 号场',
    openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }]
  };
}

function seed(db, date) {
  db.store.venues.push(baseVenue('v1'), Object.assign(baseVenue('v2'), { name: '北城篮球馆' }));
  db.store.courts.push(
    { _id: 'c1', venueId: 'v1', code: '1', name: '1号场', physicalLabel: '3号场', entranceOrder: 1, status: 'active' },
    { _id: 'c2', venueId: 'v2', code: 'A', name: 'A场', entranceOrder: 1, status: 'active' }
  );
  for (const h of [9, 10, 11]) {
    db.store.venue_slots.push({
      _id: 'c1_' + date + '_' + h, venueId: 'v1', courtId: 'c1', date, hour: h,
      start: String(h).padStart(2, '0') + ':00', end: String(h + 1).padStart(2, '0') + ':00',
      status: 'open', updatedAt: new Date(0)
    });
  }
}

test('applyReservation writes applied reservation without changing slots and guards duplicate hours', async () => {
  const db = createStore();
  const date = dateOffset(1);
  seed(db, date);
  const input = { venueId: 'v1', courtId: 'c1', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000', note: '凑人' };

  const first = await db.call('applyReservation', input, PLAYER);
  assert.equal(first.ok, true, first.error);
  assert.equal(first.reservation.status, 'applied');
  assert.equal(first.reservation.creatorOpenid, PLAYER);
  assert.deepEqual(first.reservation.slotIds, ['c1_' + date + '_9', 'c1_' + date + '_10']);
  assert.equal(db.store.venue_slots.filter(s => s.status !== 'open').length, 0);
  assert.equal(db.store.venue_slots.length, 14);

  const dup = await db.call('applyReservation', input, PLAYER);
  assert.equal(dup.ok, false);
  assert.equal(dup.error, 'ALREADY_APPLIED_SLOT');

  const overlap = await db.call('applyReservation', Object.assign({}, input, { hours: [10, 11] }), PLAYER);
  assert.equal(overlap.ok, false);
  assert.equal(overlap.error, 'ALREADY_APPLIED_SLOT');

  const other = await db.call('applyReservation', input, OTHER);
  assert.equal(other.ok, true, other.error);
  assert.equal(db.store.venue_reservations.length, 2);

  const badPhone = await db.call('applyReservation', Object.assign({}, input, { contactPhone: '12345' }), 'player-openid-3');
  assert.equal(badPhone.error, 'BAD_PHONE');

  const closed = await db.call('applyReservation', Object.assign({}, input, { hours: [3, 4] }), 'player-openid-3');
  assert.equal(closed.error, 'SLOT_CLOSED');
});

test('applyReservation rejects blocked and reserved slots before writing an application', async () => {
  const db = createStore();
  const date = dateOffset(1);
  seed(db, date);
  const input = { venueId: 'v1', courtId: 'c1', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000' };

  const blocked = await db.call('blockVenueSlot', {
    venueId: 'v1', courtId: 'c1', date, hour: 9, blockReason: '线下电话预约'
  }, OPERATOR);
  assert.equal(blocked.ok, true, blocked.error);

  const onBlocked = await db.call('applyReservation', input, PLAYER);
  assert.equal(onBlocked.ok, false);
  assert.equal(onBlocked.error, 'SLOT_CLOSED');
  assert.equal(db.store.venue_reservations.length, 0);

  const unblocked = await db.call('unblockVenueSlot', {
    venueId: 'v1', courtId: 'c1', date, hour: 9
  }, OPERATOR);
  assert.equal(unblocked.ok, true, unblocked.error);

  const applied = await db.call('applyReservation', input, PLAYER);
  assert.equal(applied.ok, true, applied.error);
  const confirmed = await db.call('confirmReservation', { reservationId: applied.reservation._id }, OPERATOR);
  assert.equal(confirmed.ok, true, confirmed.error);

  const onReserved = await db.call('applyReservation', Object.assign({}, input, { hours: [10] }), OTHER);
  assert.equal(onReserved.ok, false);
  assert.equal(onReserved.error, 'SLOT_TAKEN');
  assert.equal(db.store.venue_reservations.length, 1);

  const onClosedHour = await db.call('applyReservation', Object.assign({}, input, { hours: [3] }), OTHER);
  assert.equal(onClosedHour.error, 'SLOT_CLOSED');
});

test('confirmReservation atomically reserves slots, rolls back on SLOT_TAKEN and converges on repeat', async () => {
  const db = createStore();
  const date = dateOffset(1);
  seed(db, date);
  const input = { venueId: 'v1', courtId: 'c1', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000' };
  const a = (await db.call('applyReservation', input, PLAYER)).reservation;
  const b = (await db.call('applyReservation', input, OTHER)).reservation;

  const ok = await db.call('confirmReservation', { reservationId: a._id }, OPERATOR);
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.reservation.status, 'confirmed');
  assert.ok(ok.reservation.confirmedAt);
  const reserved = db.store.venue_slots.filter(s => s.status === 'reserved');
  assert.equal(reserved.length, 2);
  assert.ok(reserved.every(s => s.reservationId === a._id));

  const conflict = await db.call('confirmReservation', { reservationId: b._id }, ADMIN);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error, 'SLOT_TAKEN');
  assert.equal(db.store.venue_reservations.find(r => r._id === b._id).status, 'applied');
  assert.equal(db.store.venue_slots.find(s => s.hour === 11).status, 'open');
  assert.equal('reservationId' in db.store.venue_slots.find(s => s.hour === 11), false);
  assert.equal(db.store.venue_slots.find(s => s.hour === 9).reservationId, a._id);

  const repeat = await db.call('confirmReservation', { reservationId: a._id }, ADMIN);
  assert.equal(repeat.ok, true, repeat.error);
  assert.equal(repeat.reservation.status, 'confirmed');
  assert.equal(db.store.venue_slots.filter(s => s.status === 'reserved').length, 2);

  const denied = await db.call('confirmReservation', { reservationId: b._id }, 'operator-openid-2');
  assert.equal(denied.error, 'NOT_VENUE_OPERATOR');
});

test('rejectReservation requires reason, keeps slots unchanged and scopes listReservations by capability', async () => {
  const db = createStore();
  const date = dateOffset(1);
  seed(db, date);
  const applied = (await db.call('applyReservation', {
    venueId: 'v1', courtId: 'c1', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000'
  }, PLAYER)).reservation;

  const missing = await db.call('rejectReservation', { reservationId: applied._id }, OPERATOR);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'REJECT_REASON_REQUIRED');

  const rejected = await db.call('rejectReservation', {
    reservationId: applied._id, rejectReason: '该时段已有线下预约'
  }, OPERATOR);
  assert.equal(rejected.ok, true, rejected.error);
  assert.equal(rejected.reservation.status, 'rejected');
  assert.equal(rejected.reservation.rejectReason, '该时段已有线下预约');
  assert.equal(db.store.venue_slots.filter(s => s.status !== 'open').length, 0);

  const mine = await db.call('listReservations', { scope: 'mine' }, PLAYER);
  assert.equal(mine.ok, true, mine.error);
  assert.equal(mine.reservations.length, 1);
  assert.equal(mine.reservations[0].statusText, undefined);
  assert.equal(mine.reservations[0].venueName, '南城篮球馆');
  assert.equal(mine.reservations[0].courtLabel, '1号场（现场标牌：3号场）');

  const venueList = await db.call('listReservations', { scope: 'venue' }, OPERATOR);
  assert.equal(venueList.reservations.length, 1);
  assert.equal(venueList.pendingCount, 0);
  const otherVenue = await db.call('listReservations', { scope: 'venue' }, 'operator-openid-2');
  assert.equal(otherVenue.reservations.length, 0);
  const allDenied = await db.call('listReservations', { scope: 'all' }, OPERATOR);
  assert.equal(allDenied.error, 'NOT_OPERATOR');
  const all = await db.call('listReservations', { scope: 'all' }, ADMIN);
  assert.equal(all.reservations.length, 1);
});

test('reserved slots expose only 已约 and never organizer name or phone to other players', async () => {
  const db = createStore();
  const date = dateOffset(1);
  seed(db, date);
  const applied = (await db.call('applyReservation', {
    venueId: 'v1', courtId: 'c1', date, hours: [9, 10],
    organizerName: '张三', contactPhone: '13800138000', note: '私密备注'
  }, PLAYER)).reservation;
  await db.call('confirmReservation', { reservationId: applied._id }, OPERATOR);

  const grid = await db.call('getVenueSlots', { venueId: 'v1', date }, OTHER);
  assert.equal(grid.ok, true, grid.error);
  const reserved = grid.slots.filter(s => s.status === 'reserved');
  assert.equal(reserved.length, 2);
  assert.equal(JSON.stringify(reserved).includes('张三'), false);
  assert.equal(JSON.stringify(reserved).includes('13800138000'), false);
  assert.equal(JSON.stringify(reserved).includes('私密备注'), false);

  const mine = await db.call('listReservations', { scope: 'mine' }, OTHER);
  assert.equal(mine.reservations.length, 0);
  const owner = await db.call('listReservations', { scope: 'mine' }, PLAYER);
  assert.equal(owner.reservations.length, 1);
  assert.equal(owner.reservations[0].organizerName, '张三');
});

test('listReservations pendingCount counts only unexpired applied rows', async () => {
  const db = createStore();
  const today = dateOffset(0);
  const yesterday = dateOffset(-1);
  const tomorrow = dateOffset(1);
  seed(db, today);
  db.store.venue_reservations.push(Object.assign(baseDoc(yesterday, [9]), {
    _id: 'past-1', creatorOpenid: PLAYER, organizerName: '张三', contactPhone: '13800138000'
  }));
  const future = await db.call('applyReservation', {
    venueId: 'v1', courtId: 'c1', date: tomorrow, hours: [12],
    organizerName: '李四', contactPhone: '13900139000'
  }, OTHER);
  assert.equal(future.ok, true, future.error);
  const res = await db.call('listReservations', { scope: 'venue' }, OPERATOR);
  assert.equal(res.reservations.length, 2);
  assert.equal(res.pendingCount, 1);
});
