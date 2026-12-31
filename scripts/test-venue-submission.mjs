import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const duplicate = require('../miniprogram/cloudfunctions/api/venue-duplicate.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const PLAYER = 'player-openid-1';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

const photo = (openid = PLAYER, i = 0) =>
  `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${openid}-1700000000000-${i}.jpg`;

const store = {};
const context = { OPENID: PLAYER };
const queries = [];
let seq = 0;

function matches(doc, where) {
  return matchWhere(doc, where, true);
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
      queries.push({ name, where: w });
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
      command: commandStub({ remove: () => REMOVE }),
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

function resetStore() {
  for (const k of Object.keys(store)) delete store[k];
  queries.length = 0;
  seq = 0;
  store.players = [{ _id: 'p1', openid: PLAYER, nickName: '球员' }];
  store.roles = [{ _id: 'role-1', openid: ADMIN, role: 'venue_operator', status: 'active', venueIds: [] }];
}

function existingVenue(patch = {}) {
  return Object.assign({
    _id: 'v-existing',
    name: '天河篮球场',
    status: 'active',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: [photo(ADMIN, 0)]
  }, patch);
}

const submitInput = (patch = {}) => Object.assign({
  name: '新球场',
  photoIds: [photo(PLAYER, 0)],
  location: { address: '新港路 10 号', latitude: 23.10, longitude: 113.40 },
  isPaid: true,
  pendingUpdate: { name: '注入字段' }
}, patch);

test('duplicate detection uses 100 m distance or 0.8 name similarity within 3 km', () => {
  const base = {
    name: '天河体育篮球场',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 }
  };
  const far = existingVenue({ _id: 'far', name: '完全不相关的名字',
    location: { address: '远', latitude: 23.14, longitude: 113.32 } });
  const near = existingVenue({ _id: 'near', name: '完全不相关的名字',
    location: { address: '近', latitude: 23.1305, longitude: 113.32 } });
  const sameName = existingVenue({ _id: 'same', name: '天河体育 球场',
    location: { address: '同片场地', latitude: 23.135, longitude: 113.32 } });
  const similarName = existingVenue({ _id: 'similar', name: '天河体育篮球场A',
    location: { address: '隔壁', latitude: 23.132, longitude: 113.32 } });
  const acrossTown = existingVenue({ _id: 'across-town', name: '天河体育 篮球场',
    location: { address: '三公里外', latitude: 23.17, longitude: 113.32 } });
  const disabled = existingVenue({ _id: 'disabled', status: 'disabled', name: '天河体育篮球场' });

  const found = duplicate.findDuplicates(base, [far, near, sameName, similarName, acrossTown, disabled]);
  const ids = found.duplicates.map(d => d._id);
  assert.ok(ids.includes('near'));
  assert.ok(ids.includes('same'));
  assert.ok(ids.includes('similar'));
  assert.equal(ids.includes('far'), false, 'name similarity only counts within 3 km');
  assert.equal(ids.includes('across-town'), false, 'same name beyond 3 km is not a duplicate');
  assert.equal(ids.includes('disabled'), false);
  const nearMatch = found.duplicates.find(d => d._id === 'near');
  assert.ok(nearMatch.distanceM > 0 && nearMatch.distanceM <= 100);
  assert.equal(nearMatch.name, '完全不相关的名字');
  assert.ok(found.duplicates.find(d => d._id === 'same').distanceM > 100);
  assert.equal(duplicate.nameSimilarity('天河 篮球场', '天河球场'), 1);
  assert.ok(duplicate.nameSimilarity('天河篮球场', '天河篮球馆') >= 0.8);
  assert.ok(duplicate.nameSimilarity('天河篮球场', '越秀篮球场') < 0.8);
});

test('checkVenueDuplicate scans by coordinate box and reports truncated', async () => {
  resetStore();
  store.venues = [
    existingVenue({ _id: 'v1', name: '星河球场', location: { address: '星河路', latitude: 23.13, longitude: 113.32 } })
  ];
  const res = await call('checkVenueDuplicate', {
    name: '星河 篮球场',
    location: { address: '星河路', latitude: 23.1301, longitude: 113.32 }
  }, PLAYER);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].name, '星河球场');
  assert.ok(res.duplicates[0].distanceM <= 100);
  assert.equal(res.truncated, false);
  const venueQueries = queries.filter(q => q.name === 'venues');
  assert.ok(venueQueries.some(q => 'location.latitude' in q.where), 'candidate scan narrows by latitude');
  assert.equal(venueQueries.some(q => Object.keys(q.where).some(k => k.indexOf('region.') === 0)), false,
    'no province/city/district query remains');
  assert.equal(store.venues.length, 1, 'precheck must not write');

  const bad = await call('checkVenueDuplicate', { name: 'x', location: { address: '无坐标' } }, PLAYER);
  assert.equal(bad.error, 'BAD_LOCATION');

  store.venues = Array.from({ length: 1000 }, (_, i) => existingVenue({
    _id: 'bulk-' + i, name: '无关场馆' + i,
    location: { address: '一公里外', latitude: 23.14, longitude: 113.32 }
  }));
  const capped = await call('checkVenueDuplicate', {
    name: '完全不相似的名字', location: { address: '同片', latitude: 23.13, longitude: 113.32 }
  }, PLAYER);
  assert.equal(capped.ok, true, capped.error);
  assert.equal(capped.duplicates.length, 0);
  assert.equal(capped.truncated, true);
});

test('submitVenue writes pending submitted venue and hides it from player lists', async () => {
  resetStore();
  store.venues = [];
  const res = await call('submitVenue', submitInput(), PLAYER);
  assert.equal(res.ok, true, res.error);
  assert.ok(res.venueId);
  const doc = store.venues.find(v => v._id === res.venueId);
  assert.equal(doc.status, 'pending');
  assert.equal(doc.source, 'user_submitted');
  assert.equal(doc.submittedBy, PLAYER);
  assert.equal(doc.claimStatus, 'unclaimed');
  assert.deepEqual(doc.photoIds, [photo(PLAYER, 0)]);
  assert.equal(doc.region, undefined, 'submissions no longer carry province/city/district');
  assert.equal(doc.isPaid, true);
  assert.equal(doc.name, '新球场');
  assert.equal('pendingUpdate' in doc, false);
  assert.equal('note' in doc, false);
  assert.equal('operatorOpenid' in doc, false);

  const all = await call('listNearbyVenues', { latitude: 23.10, longitude: 113.40 }, PLAYER);
  assert.equal(all.ok, true, all.error);
  assert.equal(all.venues.length, 0);
  const nearby = await call('listNearbyVenues', { latitude: 23.10, longitude: 113.40 }, PLAYER);
  assert.equal(nearby.ok, true, nearby.error);
  assert.equal(nearby.venues.length, 0);
});

test('submitVenue blocks duplicates with suspected names and distances before writing', async () => {
  resetStore();
  store.venues = [existingVenue({ _id: 'v-near', name: '天河篮球场',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 } })];
  const res = await call('submitVenue', submitInput({
    name: '别的名字',
    location: { address: '天河路 3 号', latitude: 23.1302, longitude: 113.32 }
  }), PLAYER);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'DUPLICATE_VENUE');
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].name, '天河篮球场');
  assert.ok(res.duplicates[0].distanceM <= 100);
  assert.equal(store.venues.length, 1, 'duplicate submission must not write');
});

test('submitVenue validates boundary fields and requires a player profile', async () => {
  resetStore();
  store.venues = [];
  assert.equal((await call('submitVenue', submitInput({ name: '' }), PLAYER)).error, 'BAD_VENUE_NAME');
  assert.equal((await call('submitVenue', submitInput({ photoIds: [] }), PLAYER)).error, 'BAD_PHOTO');
  assert.equal((await call('submitVenue', submitInput({ photoIds: [photo(PLAYER, 0), photo(PLAYER, 1)] }), PLAYER)).error, 'BAD_PHOTO');
  assert.equal((await call('submitVenue', submitInput({ photoIds: [photo(ADMIN, 0)] }), PLAYER)).error, 'BAD_PHOTO');
  assert.equal((await call('submitVenue', submitInput({ location: { address: '无坐标' } }), PLAYER)).error, 'BAD_LOCATION');
  assert.equal((await call('submitVenue', submitInput({ location: { address: '' } }), PLAYER)).error, 'BAD_LOCATION');
  assert.equal((await call('submitVenue', submitInput({ isPaid: 'yes' }), PLAYER)).error, 'BAD_IS_PAID');
  assert.equal((await call('submitVenue', submitInput(), 'unknown-openid')).error, 'PLAYER_NOT_FOUND');
  assert.equal(store.venues.length, 0);
});

test('operator approves player-submitted venue with inline field corrections', async () => {
  resetStore();
  store.venues = [];
  const created = await call('submitVenue', submitInput({ note: '靠近地铁口' }), PLAYER);
  assert.equal(created.ok, true, created.error);
  const venueId = created.venueId;
  const denied = await call('reviewVenue', {
    venueId, action: 'approve', fields: { name: ' corrected ' }
  }, PLAYER);
  assert.equal(denied.error, 'NOT_OPERATOR');

  const approved = await call('reviewVenue', {
    venueId, action: 'approve',
    fields: {
      name: '新球场（已核实）',
      isPaid: false,
      location: { address: '新港路 12 号', latitude: 23.10, longitude: 113.40 }
    }
  }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.venue.status, 'active');
  assert.equal(approved.venue.name, '新球场（已核实）');
  assert.equal(approved.venue.isPaid, false);
  assert.equal(approved.venue.location.address, '新港路 12 号');
  assert.equal(approved.venue.region, undefined);
  assert.deepEqual(approved.venue.photoIds, [photo(PLAYER, 0)]);
  assert.equal('pendingUpdate' in approved.venue, false);
  const all = await call('listNearbyVenues', { latitude: 23.10, longitude: 113.40 }, PLAYER);
  assert.equal(all.ok, true, all.error);
  assert.equal(all.venues.length, 1);
  assert.equal(all.venues[0]._id, venueId);
});

test('operator rejects player-submitted venue with reason and keeps it hidden', async () => {
  resetStore();
  store.venues = [];
  const created = await call('submitVenue', submitInput(), PLAYER);
  const venueId = created.venueId;
  const rejected = await call('reviewVenue', { venueId, action: 'reject', reason: '与已有场馆重复' }, ADMIN);
  assert.equal(rejected.ok, true, rejected.error);
  assert.equal(rejected.venue.status, 'disabled');
  assert.equal(rejected.venue.reviewReason, '与已有场馆重复');
  assert.equal((await call('listNearbyVenues', { latitude: 23.13, longitude: 113.32 }, PLAYER)).venues.length, 0);
  assert.equal((await call('reviewVenue', { venueId, action: 'reject', reason: '' }, ADMIN)).error, 'REJECT_REASON_REQUIRED');
});
