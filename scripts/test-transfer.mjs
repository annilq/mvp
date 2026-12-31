import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OLD_OPERATOR = 'operator-old';
const NEW_OPERATOR = 'operator-new';
const PLAYER = 'player-1';
const NOW = new Date('2026-12-29T10:00:00Z');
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
  const makeChain = (where = {}, limit = 1000) => ({
    where(w) { return makeChain(Object.assign({}, where, w), limit); },
    orderBy() { return makeChain(where, limit); },
    limit(n) { return makeChain(where, n); },
    get() { return Promise.resolve({ data: rows().filter(r => matches(r, where)).slice(0, limit).map(r => Object.assign({}, r)) }); },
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

function seed() {
  for (const k of Object.keys(store)) delete store[k];
  seq = 0;
  const photo = `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${OLD_OPERATOR}-1700000000000-0.jpg`;
  store.roles = [
    { _id: 'role-old', openid: OLD_OPERATOR, role: 'venue_operator', status: 'active', venueIds: ['venue-1'] },
    { _id: 'role-new', openid: NEW_OPERATOR, role: 'venue_operator', status: 'active', venueIds: [] },
    { _id: 'role-disabled', openid: 'operator-disabled', role: 'venue_operator', status: 'disabled', venueIds: [] }
  ];
  store.venues = [{
    _id: 'venue-1', name: '南城篮球馆', status: 'active', operatorOpenid: OLD_OPERATOR,
    claimedBy: OLD_OPERATOR, photoIds: [photo], description: '旧介绍',
    pendingUpdate: { description: '新介绍' }, createdAt: NOW
  }];
  store.courts = [{ _id: 'court-1', venueId: 'venue-1', code: '1', status: 'active', entranceOrder: 1 }];
  store.venue_slots = [{ _id: 'slot-1', venueId: 'venue-1', courtId: 'court-1', date: '2027-01-02', hour: 10, status: 'reserved' }];
  store.venue_reservations = [{ _id: 'res-1', venueId: 'venue-1', courtId: 'court-1', status: 'confirmed', creatorOpenid: PLAYER }];
}

test('transferVenueOwner is operator-only and validates venue and new operator', async () => {
  seed();
  assert.equal((await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: NEW_OPERATOR }, OLD_OPERATOR)).error, 'NOT_OPERATOR');
  assert.equal((await call('transferVenueOwner', { venueId: 'missing', newOperatorOpenid: NEW_OPERATOR }, ADMIN)).error, 'VENUE_NOT_FOUND');
  assert.equal((await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: '' }, ADMIN)).error, 'BAD_OPERATOR_OPENID');
  assert.equal((await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: 'no-such-operator' }, ADMIN)).error, 'ROLE_NOT_FOUND');
  assert.equal((await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: 'operator-disabled' }, ADMIN)).error, 'VENUE_OPERATOR_NOT_ACTIVE');
  assert.equal(store.venues[0].operatorOpenid, OLD_OPERATOR);
  assert.deepEqual(store.roles[0].venueIds, ['venue-1']);
});

test('transferVenueOwner moves owner and role bindings without deleting bookings', async () => {
  seed();
  const transferred = await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: NEW_OPERATOR }, ADMIN);
  assert.equal(transferred.ok, true, transferred.error);
  assert.equal(transferred.venue.operatorOpenid, NEW_OPERATOR);
  assert.equal(transferred.venue.status, 'active');
  assert.deepEqual(store.roles[0].venueIds, []);
  assert.deepEqual(store.roles[1].venueIds, ['venue-1']);
  assert.equal(store.courts.length, 1);
  assert.equal(store.venue_slots.length, 1);
  assert.equal(store.venue_reservations.length, 1);
  assert.equal(store.venues.length, 1);
  assert.equal(store.admin_logs.length, 1);
  assert.equal(store.admin_logs[0].action, 'transferVenueOwner');

  const repeat = await call('transferVenueOwner', { venueId: 'venue-1', newOperatorOpenid: NEW_OPERATOR }, ADMIN);
  assert.equal(repeat.ok, true, repeat.error);
  assert.deepEqual(store.roles[1].venueIds, ['venue-1']);
  assert.equal(store.admin_logs.length, 1);
});

test('setVenueStatus takes a venue offline and restores it without deleting bookings', async () => {
  seed();
  assert.equal((await call('setVenueStatus', { venueId: 'venue-1', status: 'disabled' }, OLD_OPERATOR)).error, 'NOT_OPERATOR');
  assert.equal((await call('setVenueStatus', { venueId: 'venue-1', status: 'weird' }, ADMIN)).error, 'BAD_VENUE_STATUS');
  assert.equal((await call('setVenueStatus', { venueId: 'missing', status: 'disabled' }, ADMIN)).error, 'VENUE_NOT_FOUND');

  const offline = await call('setVenueStatus', { venueId: 'venue-1', status: 'disabled' }, ADMIN);
  assert.equal(offline.ok, true, offline.error);
  assert.equal(offline.venue.status, 'disabled');
  assert.equal('pendingUpdate' in offline.venue, false);
  assert.equal(store.courts.length, 1);
  assert.equal(store.venue_slots.length, 1);
  assert.equal(store.venue_reservations.length, 1);
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 0);

  const online = await call('setVenueStatus', { venueId: 'venue-1', status: 'active' }, ADMIN);
  assert.equal(online.ok, true, online.error);
  assert.equal(online.venue.status, 'active');
  assert.equal((await call('listVenues', {}, PLAYER)).venues.length, 1);
});

test('pendingUpdate review keeps player view on old data until approved or rejected', async () => {
  seed();
  const playerBefore = await call('getVenueDetail', { venueId: 'venue-1' }, PLAYER);
  assert.equal(playerBefore.venue.description, '旧介绍');
  assert.equal('pendingUpdate' in playerBefore.venue, false);

  const approved = await call('reviewVenue', { venueId: 'venue-1', action: 'approve' }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.venue.description, '新介绍');
  assert.equal('pendingUpdate' in approved.venue, false);
  assert.equal((await call('getVenueDetail', { venueId: 'venue-1' }, PLAYER)).venue.description, '新介绍');

  await call('updateVenue', { venueId: 'venue-1', description: '待审介绍' }, OLD_OPERATOR);
  assert.equal('pendingUpdate' in (await call('getVenueDetail', { venueId: 'venue-1' }, PLAYER)).venue, false);
  const rejected = await call('reviewVenue', { venueId: 'venue-1', action: 'reject', reason: '内容不实' }, ADMIN);
  assert.equal(rejected.ok, true, rejected.error);
  assert.equal(rejected.venue.status, 'active');
  assert.equal(rejected.venue.description, '新介绍');
  assert.equal(rejected.venue.reviewReason, '内容不实');
  assert.equal('pendingUpdate' in rejected.venue, false);
});

test('client friendlyError maps transfer failures', async () => {
  const clientPath = require.resolve('../miniprogram/utils/api.js');
  const clientApi = require(clientPath);
  const originalWx = globalThis.wx;
  globalThis.wx = {
    cloud: {
      callFunction: ({ data }) => Promise.resolve({ result: { ok: false, error: data.action } })
    }
  };
  try {
    await assert.rejects(() => clientApi.call('NOT_OPERATOR'), /只有运营人员可以执行此操作/);
    await assert.rejects(() => clientApi.call('VENUE_OPERATOR_NOT_ACTIVE'), /仅可转交给已授权的场地运营者/);
    await assert.rejects(() => clientApi.call('BAD_OPERATOR_OPENID'), /请选择接手场馆的场地运营者/);
    await assert.rejects(() => clientApi.call('VENUE_NOT_FOUND'), /场馆不存在或已下线/);
  } finally {
    if (originalWx === undefined) delete globalThis.wx;
    else globalThis.wx = originalWx;
  }
});
