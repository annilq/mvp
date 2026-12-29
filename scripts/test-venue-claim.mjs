import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const venues = require('../miniprogram/cloudfunctions/api/venues.js');
const apiUtils = require('../miniprogram/utils/api.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR_1 = 'operator-claim-1';
const OPERATOR_2 = 'operator-claim-2';
const DISABLED_OPERATOR = 'operator-claim-disabled';
const PLAYER = 'player-claim-1';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

const photo = openid =>
  `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${openid}-1700000000000-0.jpg`;
const region = { province: '广东省', city: '广州市', district: '天河区' };
const openRules = [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }];

const store = {};
const context = { OPENID: PLAYER };
const updates = [];
let seq = 0;
let beforeVenueUpdate = null;

function matches(doc, where) {
  return Object.keys(where).every(k => {
    const expected = where[k];
    const actual = k.split('.').reduce((o, part) => (o == null ? undefined : o[part]), doc);
    return actual === expected;
  });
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
    where(w) {
      return makeChain(Object.assign({}, where, w), limit);
    },
    orderBy() { return makeChain(where, limit); },
    limit(n) { return makeChain(where, n); },
    get() {
      return Promise.resolve({ data: rows().filter(r => matches(r, where)).slice(0, limit).map(r => Object.assign({}, r)) });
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
      if (beforeVenueUpdate && name === 'venues') {
        const hook = beforeVenueUpdate;
        beforeVenueUpdate = null;
        hook();
      }
      updates.push({ name, where: Object.assign({}, where), data });
      const found = rows().filter(r => matches(r, where));
      found.forEach(r => applyUpdate(r, data));
      return Promise.resolve({ stats: { updated: found.length } });
    },
    remove() {
      const found = rows().filter(r => matches(r, where));
      for (const r of found) rows().splice(rows().indexOf(r), 1);
      return Promise.resolve({ stats: { removed: found.length } });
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
      command: { remove: () => REMOVE },
      createCollection(name) { store[name] = store[name] || []; return Promise.resolve(); },
      collection
    };
  }
};

const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
const originalLoad = Module._load;
Module._load = function (request) {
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

function roleDoc(openid, patch = {}) {
  return Object.assign({
    _id: 'role-' + openid, openid, role: 'venue_operator',
    status: 'active', venueIds: [], createdAt: new Date(), updatedAt: new Date()
  }, patch);
}

function venueDoc(patch = {}) {
  return Object.assign({
    _id: 'v-paid', name: '天河收费球馆', status: 'active', isPaid: true, claimStatus: 'unclaimed',
    operatorOpenid: '', claimedBy: '', claimedAt: null,
    source: 'user_submitted', submittedBy: PLAYER, region,
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: [photo(PLAYER)], openRules, updatedAt: new Date()
  }, patch);
}

function resetStore() {
  for (const k of Object.keys(store)) delete store[k];
  updates.length = 0;
  seq = 0;
  beforeVenueUpdate = null;
  store.players = [
    { _id: 'p1', openid: PLAYER, nickName: '球员' },
    { _id: 'p2', openid: OPERATOR_1, nickName: '运营者一' },
    { _id: 'p3', openid: OPERATOR_2, nickName: '运营者二' },
    { _id: 'p4', openid: ADMIN, nickName: '运营人员' }
  ];
  store.roles = [
    roleDoc(OPERATOR_1),
    roleDoc(OPERATOR_2, { venueIds: ['v-previous'] }),
    roleDoc(DISABLED_OPERATOR, { status: 'disabled' })
  ];
  store.venues = [venueDoc()];
  store.courts = [];
  store.admin_logs = [];
}

test('pure claim decision allows only active paid unclaimed venue for active venue operator', () => {
  const activeRole = roleDoc(OPERATOR_1);
  assert.equal(venues.claimDecision(venueDoc(), activeRole, OPERATOR_1).claimable, true);
  assert.equal(venues.claimDecision(venueDoc({ isPaid: false }), activeRole, OPERATOR_1).error, 'VENUE_NOT_CLAIMABLE');
  assert.equal(venues.claimDecision(venueDoc({ status: 'pending' }), activeRole, OPERATOR_1).error, 'VENUE_NOT_CLAIMABLE');
  assert.equal(venues.claimDecision(venueDoc({ status: 'disabled' }), activeRole, OPERATOR_1).error, 'VENUE_NOT_CLAIMABLE');
  assert.equal(venues.claimDecision(venueDoc({ claimStatus: 'claimed', claimedBy: OPERATOR_2 }), activeRole, OPERATOR_1).error,
    'VENUE_NOT_CLAIMABLE');
  assert.equal(venues.claimDecision(venueDoc(), null, OPERATOR_1).error, 'NOT_VENUE_OPERATOR');
  assert.equal(venues.claimDecision(venueDoc(), roleDoc(OPERATOR_1, { status: 'disabled' }), OPERATOR_1).error,
    'NOT_VENUE_OPERATOR');
  assert.equal(venues.claimDecision(venueDoc(), roleDoc(OPERATOR_1, { status: 'pending' }), OPERATOR_1).error,
    'NOT_VENUE_OPERATOR');
  assert.equal(venues.claimDecision(venueDoc(), activeRole, OPERATOR_2).error, 'NOT_VENUE_OPERATOR');
  assert.deepEqual(venues.claimWhere('v-1'), {
    _id: 'v-1', status: 'active', isPaid: true, claimStatus: 'unclaimed'
  });
});

test('claimVenue atomically claims active paid venue and grants venue access', async () => {
  resetStore();
  const res = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.venue.claimStatus, 'claimed');
  assert.equal(res.venue.claimedBy, OPERATOR_1);
  assert.equal(res.venue.operatorOpenid, OPERATOR_1);
  assert.ok(res.venue.claimedAt instanceof Date);

  const conditional = updates.find(u => u.name === 'venues');
  assert.deepEqual(conditional.where, {
    _id: 'v-paid', status: 'active', isPaid: true, claimStatus: 'unclaimed'
  });
  assert.equal(conditional.data.claimStatus, 'claimed');
  assert.equal(conditional.data.claimedBy, OPERATOR_1);
  assert.equal(conditional.data.operatorOpenid, OPERATOR_1);

  const role = store.roles.find(r => r.openid === OPERATOR_1);
  assert.deepEqual(role.venueIds, ['v-paid']);
  assert.equal(store.courts.length, 0);
});

test('repeated and concurrent claims return VENUE_NOT_CLAIMABLE and converge', async () => {
  resetStore();
  const first = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(first.ok, true, first.error);
  const repeat = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(repeat.ok, false);
  assert.equal(repeat.error, 'VENUE_NOT_CLAIMABLE');

  beforeVenueUpdate = () => {
    store.venues[0].claimStatus = 'claimed';
    store.venues[0].claimedBy = OPERATOR_1;
    store.venues[0].operatorOpenid = OPERATOR_1;
    store.venues[0].claimedAt = new Date();
  };
  const loser = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_2);
  assert.equal(loser.ok, false);
  assert.equal(loser.error, 'VENUE_NOT_CLAIMABLE');
  assert.equal(store.venues[0].claimedBy, OPERATOR_1);
  assert.equal(store.venues[0].operatorOpenid, OPERATOR_1);
  assert.deepEqual(store.roles.find(r => r.openid === OPERATOR_2).venueIds, ['v-previous']);
});

test('claimVenue rejects free venues, unlisted venues and non venue operators', async () => {
  resetStore();
  const free = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(free.ok, true, free.error);
  store.venues.push(venueDoc({ _id: 'v-free', isPaid: false, claimStatus: 'unclaimed' }));
  store.venues.push(venueDoc({ _id: 'v-offline', status: 'disabled', claimStatus: 'unclaimed' }));

  const cases = [
    ['v-free', OPERATOR_2, 'VENUE_NOT_CLAIMABLE'],
    ['v-offline', OPERATOR_2, 'VENUE_NOT_CLAIMABLE'],
    ['v-missing', OPERATOR_2, 'VENUE_NOT_CLAIMABLE'],
    ['v-paid', PLAYER, 'NOT_VENUE_OPERATOR'],
    ['v-paid', DISABLED_OPERATOR, 'NOT_VENUE_OPERATOR'],
    ['v-paid', ADMIN, 'NOT_VENUE_OPERATOR']
  ];
  for (const [venueId, openid, expected] of cases) {
    const res = await call('claimVenue', { venueId }, openid);
    assert.equal(res.ok, false, venueId + '/' + openid);
    assert.equal(res.error, expected, venueId + '/' + openid);
  }
  assert.deepEqual(store.roles.find(r => r.openid === OPERATOR_2).venueIds, ['v-previous']);
});

test('after claiming operator can edit venue via pendingUpdate, add courts and open booking', async () => {
  resetStore();
  const claim = await call('claimVenue', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(claim.ok, true, claim.error);

  const edited = await call('updateVenue', {
    venueId: 'v-paid', notices: '新的注意事项', openRules
  }, OPERATOR_1);
  assert.equal(edited.ok, true, edited.error);
  assert.equal(edited.venue.status, 'active');
  assert.equal(edited.venue.notices, undefined);
  assert.equal(edited.venue.pendingUpdate.notices, '新的注意事项');
  assert.deepEqual(edited.venue.openRules, openRules);

  const detail = await call('getVenueDetail', { venueId: 'v-paid', date: '2026-12-29' }, PLAYER);
  assert.equal(detail.ok, true, detail.error);
  assert.equal(detail.venue.claimStatus, 'claimed');
  assert.equal('pendingUpdate' in detail.venue, false);
  assert.equal(detail.venue.notices, undefined);

  const added = await call('addCourt', { venueId: 'v-paid', code: '1' }, OPERATOR_1);
  assert.equal(added.ok, true, added.error);
  assert.equal(added.court.status, 'active');

  const listed = await call('listVenueCourts', { venueId: 'v-paid' }, OPERATOR_1);
  assert.equal(listed.ok, true, listed.error);
  assert.equal(listed.courts.length, 1);
  assert.equal(listed.courts[0].code, '1');

  const all = await call('listAllVenues', {}, PLAYER);
  assert.equal(all.ok, true, all.error);
  assert.equal(all.venues[0].claimStatus, 'claimed');
  assert.equal('claimStatusText' in require('../miniprogram/utils/venue-view.js').buildVenueCard(all.venues[0]), false);
});

test('friendlyError maps claim failures for users', () => {
  assert.equal(apiUtils.friendlyError('VENUE_NOT_CLAIMABLE'), '该场馆不可认领');
  assert.equal(apiUtils.friendlyError('NOT_VENUE_OPERATOR'), '只能管理自己负责的场馆');
});
