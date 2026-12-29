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
const NOW = new Date(2026, 11, 29, 10, 30);

function baseDoc(date, hours = [9, 10], status = 'applied') {
  const pad = n => String(n).padStart(2, '0');
  return {
    _id: 'res-1',
    venueId: 'v1',
    courtId: 'c1',
    date,
    start: pad(hours[0]) + ':00',
    end: pad(hours[hours.length - 1] + 1) + ':00',
    slotIds: hours.map(h => 'c1_' + date + '_' + h),
    status,
    creatorOpenid: PLAYER,
    organizerName: '张三',
    contactPhone: '13800138000',
    createdAt: new Date(0)
  };
}

test('expiredStatus derives expired from applied rows past their slot start without mutating them', () => {
  const rows = [
    Object.assign(baseDoc('2026-12-29', [11, 12]), { _id: 'future' }),
    Object.assign(baseDoc('2026-12-29', [10, 11]), { _id: 'started' }),
    Object.assign(baseDoc('2026-12-28', [9]), { _id: 'yesterday' }),
    Object.assign(baseDoc('2026-12-29', [9]), { _id: 'confirmed', status: 'confirmed' }),
    Object.assign(baseDoc('2026-12-29', [9]), { _id: 'cancelled', status: 'cancelled' })
  ];
  assert.equal(reservations.deriveStatus(rows[0], NOW), 'applied');
  assert.equal(reservations.deriveStatus(rows[1], NOW), 'expired');
  assert.equal(reservations.deriveStatus(rows[2], NOW), 'expired');
  assert.equal(reservations.deriveStatus(rows[3], NOW), 'confirmed');
  assert.equal(reservations.deriveStatus(rows[4], NOW), 'cancelled');
  assert.equal(rows[1].status, 'applied');
});

test('cancelDecision enforces status, ownership and start time for withdrawal and cancellation', () => {
  const future = baseDoc('2026-12-29', [11, 12]);
  const past = baseDoc('2026-12-29', [9, 10]);
  const confirmed = Object.assign(baseDoc('2026-12-29', [11, 12], 'confirmed'), {
    confirmedAt: new Date(0)
  });

  const withdraw = reservations.cancelDecision(future, PLAYER, NOW, {});
  assert.equal(withdraw.converged, false);
  assert.equal(withdraw.releaseSlots, false);
  assert.equal(withdraw.patch.status, 'cancelled');
  assert.equal(withdraw.patch.cancelledAt, NOW);
  assert.equal('cancelReason' in withdraw.patch, false);

  const cancel = reservations.cancelDecision(confirmed, PLAYER, NOW, { cancelReason: ' 临时有事 ' });
  assert.equal(cancel.converged, false);
  assert.equal(cancel.releaseSlots, true);
  assert.equal(cancel.patch.status, 'cancelled');
  assert.equal(cancel.patch.cancelReason, '临时有事');

  const byManager = reservations.cancelDecision(confirmed, OPERATOR, NOW, { isManager: true });
  assert.equal(byManager.releaseSlots, true);
  assert.equal(reservations.cancelDecision(confirmed, PLAYER, NOW, { isManager: true }).releaseSlots, true);

  assert.throws(() => reservations.cancelDecision(past, PLAYER, NOW, {}), /^Error: RESERVATION_PAST$/);
  assert.throws(() => reservations.cancelDecision(Object.assign({}, confirmed, { date: '2026-12-29', start: '09:00' }),
    OPERATOR, NOW, { isManager: true }), /^Error: RESERVATION_PAST$/);
  assert.throws(() => reservations.cancelDecision(future, OTHER, NOW, { isManager: true }), /^Error: RESERVATION_NOT_OWNER$/);
  assert.throws(() => reservations.cancelDecision(confirmed, OTHER, NOW, {}), /^Error: RESERVATION_NOT_OWNER$/);
  assert.throws(() => reservations.cancelDecision(Object.assign({}, future, { status: 'rejected' }), PLAYER, NOW, {}),
    /^Error: RESERVATION_NOT_APPLIED$/);
  assert.throws(() => reservations.cancelDecision(Object.assign({}, past, { status: 'expired' }), PLAYER, NOW, {}),
    /^Error: RESERVATION_PAST$/);
  assert.throws(() => reservations.cancelDecision(null, PLAYER, NOW, {}), /^Error: RESERVATION_NOT_FOUND$/);
  assert.throws(() => reservations.cancelDecision(future, PLAYER, NOW, { cancelReason: 'x'.repeat(301) }),
    /^Error: BAD_CANCEL_REASON$/);

  const cancelled = Object.assign({}, future, { status: 'cancelled' });
  assert.equal(reservations.cancelDecision(cancelled, PLAYER, NOW, {}).converged, true);
});

function createStore() {
  const store = {
    players: [{ _id: 'p1', openid: PLAYER }, { _id: 'p2', openid: OTHER },
      { _id: 'p3', openid: OPERATOR }, { _id: 'p4', openid: 'operator-openid-2' }],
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
    const makeChain = (query = { where: {}, limit: 1000, order: null }) => ({
      where(w) { return makeChain(Object.assign({}, query, { where: Object.assign({}, query.where, w) })); },
      orderBy(field, direction) { return makeChain(Object.assign({}, query, { order: { field, direction } })); },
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
        let data = rows().filter(r => matches(r, query.where));
        if (query.order) {
          const { field, direction } = query.order;
          data = data.slice().sort((a, b) => {
            const av = a[field] instanceof Date ? a[field].getTime() : a[field];
            const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
            return direction === 'desc' ? (bv > av ? 1 : bv < av ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0);
          });
        }
        return Promise.resolve({ data: data.slice(0, query.limit).map(r => Object.assign({}, r)) });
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
        command: { remove, in: values => ({ __in: true, values }) },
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

function seed(db, date) {
  db.store.venues.push(
    { _id: 'v1', name: '南城篮球馆', status: 'active', operatorOpenid: OPERATOR,
      courtLabelStyle: 'number', entranceNote: '从南门进入',
      openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }] },
    { _id: 'v2', name: '北城篮球馆', status: 'active', operatorOpenid: 'operator-openid-2',
      courtLabelStyle: 'number', entranceNote: '从西门进入',
      openRules: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '22:00' }] }
  );
  db.store.courts.push(
    { _id: 'c1', venueId: 'v1', code: '1', name: '1号场', entranceOrder: 1, status: 'active' },
    { _id: 'c2', venueId: 'v2', code: 'A', name: 'A场', entranceOrder: 1, status: 'active' }
  );
  for (const h of [9, 10, 11, 12, 13]) {
    db.store.venue_slots.push({
      _id: 'c1_' + date + '_' + h, venueId: 'v1', courtId: 'c1', date, hour: h,
      start: String(h).padStart(2, '0') + ':00', end: String(h + 1).padStart(2, '0') + ':00',
      status: 'open', updatedAt: new Date(0)
    });
  }
}

async function apply(db, date, hours, openid = PLAYER) {
  const res = await db.call('applyReservation', {
    venueId: 'v1', courtId: 'c1', date, hours, organizerName: '张三', contactPhone: '13800138000'
  }, openid);
  assert.equal(res.ok, true, res.error);
  return res.reservation;
}

function seedPastRow(db, date, hours, status, creatorOpenid = PLAYER) {
  const pad = n => String(n).padStart(2, '0');
  const doc = Object.assign(baseDoc(date, hours, status), {
    _id: 'past-res', creatorOpenid, confirmedAt: status === 'confirmed' ? new Date(0) : undefined
  });
  db.store.venue_reservations.push(doc);
  if (status === 'confirmed') {
    for (const h of hours) {
      const slot = db.store.venue_slots.find(s => s._id === 'c1_' + date + '_' + h);
      if (slot) { slot.status = 'reserved'; slot.reservationId = doc._id; }
    }
  }
  return doc;
}

test('cancelReservation withdraws applied reservation without changing slots or writing admin logs', async () => {
  const db = createStore();
  const date = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1);
  const pad = n => String(n).padStart(2, '0');
  const dateText = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  seed(db, dateText);
  const applied = await apply(db, dateText, [11, 12]);

  const denied = await db.call('cancelReservation', { reservationId: applied._id }, OTHER);
  assert.equal(denied.error, 'RESERVATION_NOT_OWNER');
  const managerDenied = await db.call('cancelReservation', { reservationId: applied._id }, OPERATOR);
  assert.equal(managerDenied.error, 'RESERVATION_NOT_OWNER');

  const withdrawn = await db.call('cancelReservation', { reservationId: applied._id }, PLAYER);
  assert.equal(withdrawn.ok, true, withdrawn.error);
  assert.equal(withdrawn.reservation.status, 'cancelled');
  assert.ok(withdrawn.reservation.cancelledAt);
  assert.equal(db.store.venue_slots.filter(s => s.status !== 'open').length, 0);
  assert.equal(db.store.admin_logs.length, 0);

  const repeat = await db.call('cancelReservation', { reservationId: applied._id }, PLAYER);
  assert.equal(repeat.ok, true, repeat.error);
  assert.equal(db.store.venue_reservations.filter(r => r._id === applied._id).length, 1);
  assert.equal(db.store.admin_logs.length, 0);
});

test('cancelReservation releases confirmed slots by reservationId and writes admin_logs for applicant and managers', async () => {
  for (const actor of [PLAYER, OPERATOR, ADMIN]) {
    const db = createStore();
    const date = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1);
    const pad = n => String(n).padStart(2, '0');
    const dateText = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    seed(db, dateText);
    const first = await apply(db, dateText, [11, 12], PLAYER);
    const other = await apply(db, dateText, [13], OTHER);
    assert.equal((await db.call('confirmReservation', { reservationId: first._id }, OPERATOR)).ok, true);
    assert.equal((await db.call('confirmReservation', { reservationId: other._id }, OPERATOR)).ok, true);
    const stray = db.store.venue_slots.find(s => s._id === 'c1_' + dateText + '_9');
    stray.status = 'reserved';
    stray.reservationId = 'stray-res';

    const cancelled = await db.call('cancelReservation', {
      reservationId: first._id, cancelReason: ' 临时有事 '
    }, actor);
    assert.equal(cancelled.ok, true, cancelled.error);
    assert.equal(cancelled.reservation.status, 'cancelled');
    assert.equal(cancelled.reservation.cancelReason, '临时有事');
    assert.ok(cancelled.reservation.cancelledAt);
    const freed = db.store.venue_slots.filter(s => s._id === 'c1_' + dateText + '_11'
      || s._id === 'c1_' + dateText + '_12');
    assert.ok(freed.every(s => s.status === 'open' && !('reservationId' in s)));
    assert.equal(db.store.venue_slots.find(s => s._id === 'c1_' + dateText + '_13').reservationId, other._id);
    assert.equal(db.store.venue_slots.find(s => s._id === 'c1_' + dateText + '_9').reservationId, 'stray-res');
    assert.equal(db.store.admin_logs.length, 1);
    const log = db.store.admin_logs[0];
    assert.equal(log.actorOpenid, actor);
    assert.equal(log.action, 'cancelReservation');
    assert.equal(log.targetType, 'reservation');
    assert.equal(log.targetId, first._id);
    assert.ok(log.detail.includes('南城篮球馆'));
    assert.ok(log.createdAt);
  }
});

test('cancelReservation returns RESERVATION_PAST after slot start and keeps the record and slots', async () => {
  const db = createStore();
  const pad = n => String(n).padStart(2, '0');
  const today = NOW.getFullYear() + '-' + pad(NOW.getMonth() + 1) + '-' + pad(NOW.getDate());
  seed(db, today);
  const past = seedPastRow(db, today, [11, 12], 'confirmed');

  const denied = await db.call('cancelReservation', { reservationId: past._id }, PLAYER);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'RESERVATION_PAST');
  assert.equal(db.store.venue_reservations.filter(r => r._id === past._id).length, 1);
  assert.equal(db.store.venue_reservations.find(r => r._id === past._id).status, 'confirmed');
  assert.equal(db.store.venue_slots.filter(s => s.status === 'reserved').length, 2);
  assert.equal(db.store.admin_logs.length, 0);

  const managerDenied = await db.call('cancelReservation', { reservationId: past._id }, ADMIN);
  assert.equal(managerDenied.error, 'RESERVATION_PAST');
});

test('listReservations derives and persists expired applied rows and hides them from my slot grid', async () => {
  const db = createStore();
  const clock = new Date();
  const pad = n => String(n).padStart(2, '0');
  const today = clock.getFullYear() + '-' + pad(clock.getMonth() + 1) + '-' + pad(clock.getDate());
  const startHour = Math.min(clock.getHours(), 21);
  seed(db, today);
  const expired = seedPastRow(db, today, [startHour, startHour + 1], 'applied');

  const mine = await db.call('listReservations', { scope: 'mine' }, PLAYER);
  assert.equal(mine.ok, true, mine.error);
  assert.equal(mine.reservations.find(r => r._id === expired._id).status, 'expired');
  assert.equal(db.store.venue_reservations.find(r => r._id === expired._id).status, 'expired');
  const venueList = await db.call('listReservations', { scope: 'venue' }, OPERATOR);
  assert.equal(venueList.pendingCount, 0);

  const grid = await db.call('getVenueSlots', { venueId: 'v1', date: today }, PLAYER);
  assert.equal(grid.ok, true, grid.error);
  const started = grid.slots.find(s => s.courtId === 'c1' && s.hour === startHour);
  const later = grid.slots.find(s => s.courtId === 'c1' && s.hour === startHour + 1);
  assert.equal(started.status, 'past');
  assert.equal(later.status, 'open');
});

test('listAdminLogs exposes cancellation logs to operator and venue operator scoped to their venues', async () => {
  const db = createStore();
  const pad = n => String(n).padStart(2, '0');
  const date = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1);
  const dateText = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  seed(db, dateText);
  const first = await apply(db, dateText, [11], PLAYER);
  assert.equal((await db.call('confirmReservation', { reservationId: first._id }, OPERATOR)).ok, true);
  assert.equal((await db.call('cancelReservation', { reservationId: first._id }, PLAYER)).ok, true);
  const other = await db.call('applyReservation', {
    venueId: 'v2', courtId: 'c2', date: dateText, hours: [11],
    organizerName: '王五', contactPhone: '13700137000'
  }, OTHER);
  assert.equal(other.ok, true, other.error);
  assert.equal((await db.call('confirmReservation', { reservationId: other.reservation._id }, 'operator-openid-2')).ok, true);
  assert.equal((await db.call('cancelReservation', { reservationId: other.reservation._id }, 'operator-openid-2')).ok, true);

  const all = await db.call('listAdminLogs', { action: 'cancelReservation' }, ADMIN);
  assert.equal(all.ok, true, all.error);
  assert.equal(all.logs.length, 2);
  assert.equal(all.truncated, false);
  const scoped = await db.call('listAdminLogs', { action: 'cancelReservation' }, OPERATOR);
  assert.equal(scoped.ok, true, scoped.error);
  assert.equal(scoped.logs.length, 1);
  assert.equal(scoped.logs[0].targetId, first._id);
  const denied = await db.call('listAdminLogs', {}, PLAYER);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'NOT_VENUE_OPERATOR');
});
