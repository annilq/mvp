import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { region as canonicalRegion } from './region-fixture.mjs';

const require = createRequire(import.meta.url);
const duplicate = require('../miniprogram/cloudfunctions/api/venue-duplicate.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const PLAYER = 'player-openid-1';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

const photo = (openid = PLAYER, i = 0) =>
  `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${openid}-1700000000000-${i}.jpg`;
const region = (city = '广州市', district = '天河区') => canonicalRegion('广东省', city, district);

const store = {};
const context = { OPENID: PLAYER };
const queries = [];
let seq = 0;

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
    region: region(),
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: [photo(ADMIN, 0)]
  }, patch);
}

const submitInput = (patch = {}) => Object.assign({
  name: '新球场',
  photoIds: [photo(PLAYER, 0)],
  location: { address: '新港路 10 号', latitude: 23.10, longitude: 113.40 },
  region: region(),
  isPaid: true,
  pendingUpdate: { name: '注入字段' }
}, patch);

test('duplicate detection uses 100 m distance or 0.8 normalized name similarity in same region', () => {
  const base = {
    name: '天河体育篮球场',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    region: region()
  };
  const far = existingVenue({ _id: 'far', name: '完全不相关的名字',
    location: { address: '远', latitude: 23.14, longitude: 113.32 } });
  const near = existingVenue({ _id: 'near', name: '完全不相关的名字',
    location: { address: '近', latitude: 23.1305, longitude: 113.32 } });
  const sameName = existingVenue({ _id: 'same', name: '天河体育 球场', location: { address: '无坐标' } });
  const similarName = existingVenue({ _id: 'similar', name: '天河体育篮球场A', location: { address: '无坐标' } });
  const otherDistrict = existingVenue({ _id: 'other-district', name: '天河体育 篮球场',
    region: region('广州市', '越秀区'), location: { address: '无坐标' } });
  const disabled = existingVenue({ _id: 'disabled', status: 'disabled', name: '天河体育篮球场' });

  const found = duplicate.findDuplicates(base, [far, near, sameName, similarName, otherDistrict, disabled]);
  const ids = found.duplicates.map(d => d._id);
  assert.ok(ids.includes('near'));
  assert.ok(ids.includes('same'));
  assert.ok(ids.includes('similar'));
  assert.equal(ids.includes('far'), false);
  assert.equal(ids.includes('other-district'), false);
  assert.equal(ids.includes('disabled'), false);
  const nearMatch = found.duplicates.find(d => d._id === 'near');
  assert.ok(nearMatch.distanceM > 0 && nearMatch.distanceM <= 100);
  assert.equal(nearMatch.name, '完全不相关的名字');
  assert.equal(found.duplicates.find(d => d._id === 'same').distanceM, undefined);
  assert.equal(duplicate.nameSimilarity('天河 篮球场', '天河球场'), 1);
  assert.ok(duplicate.nameSimilarity('天河篮球场', '天河篮球馆') >= 0.8);
  assert.ok(duplicate.nameSimilarity('天河篮球场', '越秀篮球场') < 0.8);
});

test('checkVenueDuplicate filters by city or district in database and reports truncated', async () => {
  resetStore();
  store.venues = [
    existingVenue({ _id: 'v1', name: '星河球场', location: { address: '星河路', latitude: 23.13, longitude: 113.32 } })
  ];
  const res = await call('checkVenueDuplicate', {
    name: '星河 篮球场',
    location: { address: '星河路', latitude: 23.1301, longitude: 113.32 },
    region: region()
  }, PLAYER);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].name, '星河球场');
  assert.ok(res.duplicates[0].distanceM <= 100);
  assert.equal(res.truncated, false);
  const venueQueries = queries.filter(q => q.name === 'venues');
  assert.ok(venueQueries.some(q => q.where['region.cityCode'] === '4401'));
  assert.ok(venueQueries.some(q => q.where['region.districtCode'] === '440106'));
  assert.equal(store.venues.length, 1, 'precheck must not write');

  const bad = await call('checkVenueDuplicate', { name: 'x', location: { address: 'a' }, region: { city: '广州市' } }, PLAYER);
  assert.equal(bad.error, 'BAD_REGION');

  store.venues = Array.from({ length: 1000 }, (_, i) => existingVenue({ _id: 'bulk-' + i, name: '无关场馆' + i }));
  const capped = await call('checkVenueDuplicate', {
    name: '完全不相似的名字', location: { address: '无坐标' }, region: region()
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
  assert.deepEqual(doc.region, region());
  assert.equal(doc.isPaid, true);
  assert.equal(doc.name, '新球场');
  assert.equal('pendingUpdate' in doc, false);
  assert.equal('note' in doc, false);
  assert.equal('operatorOpenid' in doc, false);

  const all = await call('listAllVenues', {}, PLAYER);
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
  assert.equal((await call('submitVenue', submitInput({ region: { province: '广东省' } }), PLAYER)).error, 'BAD_REGION');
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
      location: { address: '新港路 12 号', latitude: 23.10, longitude: 113.40 },
      region: region('广州市', '海珠区')
    }
  }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.venue.status, 'active');
  assert.equal(approved.venue.name, '新球场（已核实）');
  assert.equal(approved.venue.isPaid, false);
  assert.equal(approved.venue.location.address, '新港路 12 号');
  assert.equal(approved.venue.region.district, '海珠区');
  assert.deepEqual(approved.venue.photoIds, [photo(PLAYER, 0)]);
  assert.equal('pendingUpdate' in approved.venue, false);
  const all = await call('listAllVenues', { province: '广东省', city: '广州市', district: '海珠区' }, PLAYER);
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
  assert.equal((await call('listAllVenues', {}, PLAYER)).venues.length, 0);
  assert.equal((await call('reviewVenue', { venueId, action: 'reject', reason: '' }, ADMIN)).error, 'REJECT_REASON_REQUIRED');
});
