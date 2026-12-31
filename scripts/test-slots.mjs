import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const slots = require('../miniprogram/cloudfunctions/api/slots.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR = 'operator-openid-1';
const OTHER = 'operator-openid-2';
const PLAYER = 'player-openid-1';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

test('validateDate and parseHour guard boundary inputs', () => {
  assert.equal(slots.validateDate('2026-12-29'), '2026-12-29');
  assert.equal(slots.validateDate('2028-02-29'), '2028-02-29');
  assert.throws(() => slots.validateDate('2027-02-29'), /^Error: BAD_DATE$/);
  assert.throws(() => slots.validateDate('2026-13-01'), /^Error: BAD_DATE$/);
  assert.throws(() => slots.validateDate('2026/12/29'), /^Error: BAD_DATE$/);
  assert.throws(() => slots.validateDate(''), /^Error: BAD_DATE$/);

  assert.equal(slots.parseHour(0), 0);
  assert.equal(slots.parseHour('21'), 21);
  assert.equal(slots.parseHour(23), 23);
  assert.throws(() => slots.parseHour('24'), /^Error: BAD_HOUR$/);
  assert.throws(() => slots.parseHour('-1'), /^Error: BAD_HOUR$/);
  assert.throws(() => slots.parseHour('08:00'), /^Error: BAD_HOUR$/);
  assert.throws(() => slots.parseHour(undefined), /^Error: BAD_HOUR$/);
});

test('hoursForRules generates full-hour containment and union of overlapping rules', () => {
  const weekday = 2;
  assert.deepEqual(slots.hoursForRules([
    { weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }
  ], weekday), Array.from({ length: 14 }, (_, i) => i + 8));

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '08:00', end: '21:30' }
  ], weekday), Array.from({ length: 13 }, (_, i) => i + 8));

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '08:30', end: '22:00' }
  ], weekday), Array.from({ length: 13 }, (_, i) => i + 9));

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '08:00', end: '08:59' }
  ], weekday), []);

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '08:30', end: '10:00' },
    { weekdays: [2], start: '10:00', end: '12:00' }
  ], weekday), [9, 10, 11]);

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '08:00', end: '10:00' },
    { weekdays: [2], start: '09:00', end: '12:00' }
  ], weekday), [8, 9, 10, 11]);

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [1, 3], start: '08:00', end: '22:00' }
  ], weekday), []);

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '00:00', end: '24:00' }
  ], weekday), []);

  assert.deepEqual(slots.hoursForRules([
    { weekdays: [2], start: '00:00', end: '23:59' }
  ], weekday), Array.from({ length: 23 }, (_, i) => i));
});

test('dayHours respects court override, merged closedDates and Monday-first weekday', () => {
  const venue = {
    openRules: [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }],
    closedDates: ['2026-12-30']
  };
  assert.equal(slots.weekdayOf('2026-12-29'), 2);
  assert.equal(slots.weekdayOf('2026-12-28'), 1);
  assert.equal(slots.weekdayOf('2027-01-03'), 7);

  assert.deepEqual(slots.dayHours(venue, {}, '2026-12-29'),
    Array.from({ length: 14 }, (_, i) => i + 8));
  assert.deepEqual(slots.dayHours(venue, {}, '2026-12-30'), []);
  assert.deepEqual(slots.dayHours(venue, { closedDates: ['2026-12-29'] }, '2026-12-29'), []);
  assert.deepEqual(slots.dayHours(venue, { closedDates: ['2026-12-31'] }, '2026-12-31'), []);
  assert.deepEqual(slots.dayHours(venue, {
    openRules: [{ weekdays: [2], start: '10:00', end: '12:30' }]
  }, '2026-12-29'), [10, 11]);
  assert.deepEqual(slots.dayHours(venue, { openRules: [] }, '2027-01-02'), []);
});

test('slotDoc fixes deterministic identity, whole-hour times and open state', () => {
  const now = new Date('2026-12-29T01:00:00Z');
  const doc = slots.slotDoc('v1', 'c1', '2026-12-29', 8, now);
  assert.equal(doc._id, 'c1_2026-12-29_8');
  assert.equal(doc.venueId, 'v1');
  assert.equal(doc.courtId, 'c1');
  assert.equal(doc.date, '2026-12-29');
  assert.equal(doc.hour, 8);
  assert.equal(doc.start, '08:00');
  assert.equal(doc.end, '09:00');
  assert.equal(doc.status, 'open');
  assert.deepEqual(doc.updatedAt, now);
  assert.equal('reservationId' in doc, false);
  assert.equal('blockReason' in doc, false);
  assert.equal('blockedBy' in doc, false);
  assert.equal(slots.slotDoc('v1', 'c1', '2026-12-29', 23, now).end, '24:00');
});

test('deriveSlotStatus separates stored three states from closed and past', () => {
  const now = new Date(2026, 11, 29, 10, 30);
  assert.equal(slots.deriveSlotStatus({ status: 'open' }, { hour: 9, allowed: true, closed: false, now, date: '2026-12-29' }), 'past');
  assert.equal(slots.deriveSlotStatus({ status: 'reserved' }, { hour: 9, allowed: true, closed: false, now, date: '2026-12-29' }), 'past');
  assert.equal(slots.deriveSlotStatus({ status: 'blocked' }, { hour: 9, allowed: true, closed: false, now, date: '2026-12-29' }), 'past');
  assert.equal(slots.deriveSlotStatus({ status: 'blocked' }, { hour: 11, allowed: true, closed: false, now, date: '2026-12-29' }), 'blocked');
  assert.equal(slots.deriveSlotStatus({ status: 'reserved' }, { hour: 11, allowed: false, closed: false, now, date: '2026-12-29' }), 'reserved');
  assert.equal(slots.deriveSlotStatus({ status: 'open' }, { hour: 11, allowed: false, closed: false, now, date: '2026-12-29' }), 'closed');
  assert.equal(slots.deriveSlotStatus({ status: 'open' }, { hour: 11, allowed: true, closed: true, now, date: '2026-12-29' }), 'closed');
  assert.equal(slots.deriveSlotStatus({ status: 'open' }, { hour: 11, allowed: true, closed: false, now, date: '2026-12-29', mine: true }), 'mine');
  assert.equal(slots.deriveSlotStatus(null, { hour: 11, allowed: true, closed: false, now, date: '2026-12-29' }), 'open');
  assert.equal(slots.deriveSlotStatus(null, { hour: 11, allowed: true, closed: false, now, date: '2026-12-28' }), 'past');
});

function createStore() {
  const store = {
    players: [{ _id: 'p1', openid: PLAYER }, { _id: 'p2', openid: 'player-openid-2' }],
    roles: [{ _id: 'r1', openid: OPERATOR, role: 'venue_operator', status: 'active', venueIds: ['v1'] }],
    venues: [], courts: [], venue_slots: [], venue_reservations: [], admin_logs: []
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
        command: commandStub({ remove }),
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

function baseVenue() {
  return {
    _id: 'v1', name: '南城篮球馆', status: 'active', operatorOpenid: OPERATOR,
    courtLabelStyle: 'number', openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }]
  };
}

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

test('getVenueSlots generates exact hours for 08:00-22:00 and 21:30 end and derives six states', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts.push({ _id: 'c1', venueId: 'v1', code: '1', entranceOrder: 1, status: 'active' });

  const res = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.truncated, false);
  assert.equal(res.slots.length, 24);
  assert.equal(res.slots.filter(s => s.status === 'open').length, 14);
  assert.equal(res.slots.filter(s => s.status === 'closed').length, 10);
  assert.equal(db.store.venue_slots.length, 14);
  const generated = db.store.venue_slots.slice().sort((a, b) => a.hour - b.hour);
  assert.equal(generated[0].start, '08:00');
  assert.equal(generated[0].end, '09:00');
  assert.equal(generated[13].start, '21:00');
  assert.equal(generated[13].end, '22:00');

  const today = await db.call('getVenueSlots', { venueId: 'v1', date: dateOffset(0) }, PLAYER);
  assert.equal(today.ok, true, today.error);
  assert.equal(today.slots.find(s => s.hour === 0).status, 'past');

  db.store.venues[0].openRules = [{ weekdays: [slots.weekdayOf(tomorrow)], start: '08:00', end: '21:30' }];
  db.store.venue_slots = [];
  const clipping = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(clipping.ok, true, clipping.error);
  assert.equal(db.store.venue_slots.length, 13);
  const last = db.store.venue_slots.slice().sort((a, b) => a.hour - b.hour).pop();
  assert.equal(last.start, '20:00');
  assert.equal(last.end, '21:00');

  db.store.venue_slots = [
    { _id: 'c1_' + tomorrow + '_11', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 11,
      start: '11:00', end: '12:00', status: 'reserved', reservationId: 'res1' },
    { _id: 'c1_' + tomorrow + '_12', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12,
      start: '12:00', end: '13:00', status: 'blocked', blockReason: '维护', blockedBy: OPERATOR }
  ];
  db.store.venue_reservations.push({
    _id: 'res2', venueId: 'v1', courtId: 'c1', date: tomorrow, start: '14:00', end: '16:00',
    status: 'applied', creatorOpenid: PLAYER
  });
  const states = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(states.ok, true, states.error);
  assert.equal(states.slots.find(s => s.hour === 11).status, 'reserved');
  assert.equal(states.slots.find(s => s.hour === 12).status, 'blocked');
  assert.equal(states.slots.find(s => s.hour === 14).status, 'mine');
  assert.equal(states.slots.find(s => s.hour === 15).status, 'mine');
  assert.equal(states.slots.find(s => s.hour === 16).status, 'open');
  assert.equal(states.slots.find(s => s.hour === 22).status, 'closed');
});

test('ensureVenueSlots is idempotent and never overwrites reserved or blocked slots', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts.push({ _id: 'c1', venueId: 'v1', code: '1', entranceOrder: 1, status: 'active' });
  db.store.venue_slots.push(
    { _id: 'c1_' + tomorrow + '_9', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 9,
      start: '09:00', end: '10:00', status: 'reserved', reservationId: 'res1', updatedAt: new Date(0) },
    { _id: 'c1_' + tomorrow + '_10', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 10,
      start: '10:00', end: '11:00', status: 'blocked', blockReason: '维修', blockedBy: OPERATOR, updatedAt: new Date(0) }
  );
  const first = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(first.ok, true, first.error);
  assert.equal(db.store.venue_slots.length, 14);
  const second = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(second.ok, true, second.error);
  assert.equal(db.store.venue_slots.length, 14);
  assert.equal(db.store.venue_slots.find(s => s.hour === 9).status, 'reserved');
  assert.equal(db.store.venue_slots.find(s => s.hour === 9).reservationId, 'res1');
  assert.equal(db.store.venue_slots.find(s => s.hour === 10).status, 'blocked');
  assert.equal(db.store.venue_slots.find(s => s.hour === 10).blockReason, '维修');
  assert.equal(second.slots.find(s => s.hour === 9).status, 'reserved');
  assert.equal(second.slots.find(s => s.hour === 10).status, 'blocked');
});

test('getVenueSlots bounds a venue-day read to 480 docs and reports truncated', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts = Array.from({ length: 20 }, (_, i) => ({
    _id: 'c' + (i + 1), venueId: 'v1', code: String(i + 1), entranceOrder: i + 1, status: 'active'
  }));
  const first = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(first.ok, true, first.error);
  assert.equal(db.store.venue_slots.length, 280);
  assert.equal(first.slots.length, 480);
  assert.equal(first.truncated, false);

  db.store.venue_slots = [];
  for (let ci = 1; ci <= 20; ci++) {
    for (let h = 0; h < 24; h++) {
      db.store.venue_slots.push({
        _id: 'c' + ci + '_' + tomorrow + '_' + h, venueId: 'v1', courtId: 'c' + ci,
        date: tomorrow, hour: h, start: String(h).padStart(2, '0') + ':00',
        end: String(h + 1).padStart(2, '0') + ':00', status: 'open'
      });
    }
  }
  const bounded = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(bounded.ok, true, bounded.error);
  assert.equal(bounded.slots.length, 480);
  assert.equal(bounded.truncated, true);
  assert.equal(db.store.venue_slots.length, 480);
  const one = await db.call('getVenueSlots', { venueId: 'v1', courtId: 'c1', date: tomorrow }, PLAYER);
  assert.equal(one.ok, true, one.error);
  assert.equal(one.slots.length, 24);
  assert.equal(one.truncated, false);
});

test('getVenueDetail includes slots for the selected date', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts.push({ _id: 'c1', venueId: 'v1', code: '1', entranceOrder: 1, status: 'active' });
  const res = await db.call('getVenueDetail', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.slots.length, 24);
  assert.equal(db.store.venue_slots.length, 14);
  assert.equal(res.truncated, false);
});

test('blockVenueSlot requires manager, reason, open future slot and records block metadata', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts.push({ _id: 'c1', venueId: 'v1', code: '1', entranceOrder: 1, status: 'active' });

  const forbidden = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12, blockReason: '电话预约' }, PLAYER);
  assert.equal(forbidden.error, 'NOT_VENUE_OPERATOR');
  assert.equal(db.store.venue_slots.length, 0);

  const noReason = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12 }, OPERATOR);
  assert.equal(noReason.error, 'BLOCK_REASON_REQUIRED');
  assert.equal(db.store.venue_slots.length, 0);

  const badHour = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 23, blockReason: '电话预约' }, OPERATOR);
  assert.equal(badHour.error, 'SLOT_CLOSED');

  db.store.venues[0].closedDates = [dateOffset(2)];
  const closed = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: dateOffset(2), hour: 12, blockReason: '电话预约' }, OPERATOR);
  assert.equal(closed.error, 'SLOT_CLOSED');

  const pastHour = Math.min(21, new Date().getHours() - 1);
  if (pastHour >= 8) {
    const past = await db.call('blockVenueSlot',
      { venueId: 'v1', courtId: 'c1', date: dateOffset(0), hour: pastHour, blockReason: '电话预约' }, OPERATOR);
    assert.equal(past.error, 'SLOT_PAST');
  }

  const ok = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12, blockReason: ' 线下电话预约 ' }, OPERATOR);
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.slot.status, 'blocked');
  assert.equal(ok.slot.blockReason, '线下电话预约');
  assert.equal(ok.slot.blockedBy, OPERATOR);
  assert.equal(ok.slot.start, '12:00');
  assert.equal(ok.slot.end, '13:00');
  assert.equal(db.store.venue_reservations.length, 0);

  const again = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12, blockReason: '再次锁场' }, OPERATOR);
  assert.equal(again.error, 'SLOT_NOT_OPEN');
  assert.equal(db.store.venue_slots.find(s => s.hour === 12).blockReason, '线下电话预约');

  const admin = await db.call('blockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 13, blockReason: '场地维护' }, ADMIN);
  assert.equal(admin.ok, true, admin.error);
  assert.equal(admin.slot.blockedBy, ADMIN);

  const view = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow, forOperator: true }, PLAYER);
  assert.equal(view.slots.find(s => s.hour === 12).status, 'blocked');
  assert.equal(view.slots.find(s => s.hour === 13).status, 'blocked');
  assert.equal('blockReason' in view.slots.find(s => s.hour === 12), false);
  const managerView = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, OPERATOR);
  assert.equal(managerView.slots.find(s => s.hour === 12).blockReason, '线下电话预约');
});

test('unblockVenueSlot restores only blocked slots with remove() clearing block metadata', async () => {
  const db = createStore();
  const tomorrow = dateOffset(1);
  db.store.venues.push(baseVenue());
  db.store.courts.push({ _id: 'c1', venueId: 'v1', code: '1', entranceOrder: 1, status: 'active' });
  db.store.venue_slots.push(
    { _id: 'c1_' + tomorrow + '_12', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12,
      start: '12:00', end: '13:00', status: 'blocked', blockReason: '电话预约', blockedBy: OPERATOR },
    { _id: 'c1_' + tomorrow + '_13', venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 13,
      start: '13:00', end: '14:00', status: 'reserved', reservationId: 'res1' }
  );

  const forbidden = await db.call('unblockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12 }, PLAYER);
  assert.equal(forbidden.error, 'NOT_VENUE_OPERATOR');

  const wrongBlocker = await db.call('unblockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12 }, ADMIN);
  assert.equal(wrongBlocker.error, 'SLOT_NOT_BLOCKED');
  assert.equal(db.store.venue_slots.find(s => s.hour === 12).status, 'blocked');

  const reserved = await db.call('unblockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 13 }, OPERATOR);
  assert.equal(reserved.error, 'SLOT_NOT_BLOCKED');
  assert.equal(db.store.venue_slots.find(s => s.hour === 13).status, 'reserved');

  const ok = await db.call('unblockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12 }, OPERATOR);
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.slot.status, 'open');
  assert.equal('blockReason' in ok.slot, false);
  assert.equal('blockedBy' in ok.slot, false);
  assert.equal('reservationId' in ok.slot, false);

  const again = await db.call('unblockVenueSlot',
    { venueId: 'v1', courtId: 'c1', date: tomorrow, hour: 12 }, OPERATOR);
  assert.equal(again.error, 'SLOT_NOT_BLOCKED');

  const view = await db.call('getVenueSlots', { venueId: 'v1', date: tomorrow }, PLAYER);
  assert.equal(view.slots.find(s => s.hour === 12).status, 'open');
  assert.equal(view.slots.find(s => s.hour === 13).status, 'reserved');
});
