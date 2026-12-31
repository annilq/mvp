import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const v = require('../miniprogram/cloudfunctions/api/venues.js');

const ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const OPERATOR = 'operator-openid-1';
const PLAYER = 'player-openid-1';
const REMOVE = { __remove: true };
const remove = () => REMOVE;

const photo = (i = 0) => `cloud://avatars.7768-whoismvp-d5gv7x9b78f2ed337/avatars/venues/${OPERATOR}-1700000000000-${i}.jpg`;

const validInput = () => ({
  name: '南城篮球馆',
  operatorContact: '张三',
  contactPhone: '13800138000',
  photoIds: [photo(0)],
  location: { address: '南城区体育路 1 号', latitude: 23.02, longitude: 113.75 },
  openRules: [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }],
  entranceNote: '从南门进入，从左到右依次为 1、2、3、4 号场'
});

const store = {};
const context = { OPENID: PLAYER };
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
    where(w) { return makeChain(Object.assign({}, where, w), limit); },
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

function resetStore() {
  for (const k of Object.keys(store)) delete store[k];
  seq = 0;
  store.roles = [
    { _id: 'role-1', openid: OPERATOR, role: 'venue_operator', status: 'active', venueIds: [] }
  ];
}

function activeVenue(patch = {}) {
  return Object.assign({
    _id: 'v-' + (++seq),
    name: '基准球馆',
    status: 'active',
    location: { address: '体育路 1 号', latitude: 23.0, longitude: 113.0 },
    photoIds: [photo(0)],
    pendingUpdate: null
  }, patch);
}

test('venue location requires valid coordinates and rejects partial or out-of-range values', () => {
  assert.deepEqual(v.validateLocation({ address: '体育路 1 号', latitude: 23.0, longitude: 113.0 }),
    { address: '体育路 1 号', latitude: 23.0, longitude: 113.0 });
  assert.throws(() => v.validateLocation({ address: '体育路 1 号' }), /^Error: BAD_LOCATION$/);
  assert.throws(() => v.validateLocation({ address: '体育路 1 号', latitude: 23.0 }), /^Error: BAD_LOCATION$/);
  assert.throws(() => v.validateLocation({ address: '体育路 1 号', latitude: 91, longitude: 113 }), /^Error: BAD_LOCATION$/);
  assert.throws(() => v.validateLocation(null), /^Error: BAD_LOCATION$/);

  const active = { _id: 'v1', status: 'active', location: { address: '旧', latitude: 23.0, longitude: 113.0 } };
  const patch = v.buildUpdateData({ location: { address: '新', latitude: 23.1, longitude: 113.4 } },
    active, new Date(), remove, OPERATOR);
  assert.equal(patch.pendingUpdate.location.address, '新');
  assert.throws(() => v.buildUpdateData({ location: { address: '无坐标' } },
    active, new Date(), remove, OPERATOR), /^Error: BAD_LOCATION$/);
});

test('haversine distance and nearby builder sort ascending within radius and hide pendingUpdate', () => {
  assert.ok(Math.abs(v.haversineKm(0, 0, 0, 1) - 111.195) < 0.05);
  assert.equal(v.haversineKm(23, 113, 23, 113), 0);

  const rows = [
    activeVenue({ _id: 'far', location: { address: '远', latitude: 23.08, longitude: 113.0 } }),
    activeVenue({ _id: 'near2', name: '二', location: { address: '近二', latitude: 23.005, longitude: 113.0 } }),
    activeVenue({ _id: 'inactive', status: 'pending', location: { address: '待审', latitude: 23.0, longitude: 113.0 } }),
    activeVenue({ _id: 'no-coords', location: { address: '无坐标' } }),
    activeVenue({ _id: 'near1', name: '一', pendingUpdate: { name: '待审新名' },
      location: { address: '近一', latitude: 23.0, longitude: 113.0 } })
  ];
  const nearby = v.buildNearbyResult(rows, { latitude: 23.0, longitude: 113.0 });
  assert.deepEqual(nearby.venues.map(x => x._id), ['near1', 'near2']);
  assert.equal(nearby.venues[0].name, '一');
  assert.equal('pendingUpdate' in nearby.venues[0], false);
  assert.equal(nearby.venues[0].distanceKm, 0);
  assert.ok(nearby.venues[1].distanceKm > 0.5 && nearby.venues[1].distanceKm < 0.6);
  assert.equal(v.buildNearbyResult(rows, { latitude: 23.0, longitude: 113.0, radius: 20 }).venues.length, 3);
  assert.throws(() => v.buildNearbyResult(rows, { latitude: 91, longitude: 113 }), /^Error: BAD_LOCATION$/);
  assert.throws(() => v.buildNearbyResult(rows, { latitude: 23.0, longitude: 113.0, radius: 200 }), /^Error: BAD_LOCATION$/);
});

test('cloud dispatcher serves one coordinate based list and scopes by radius', async () => {
  resetStore();
  const created = await call('createVenue', validInput(), OPERATOR);
  assert.equal(created.ok, true, created.error);
  assert.equal(created.venue.region, undefined);
  assert.deepEqual(created.venue.location,
    { address: '南城区体育路 1 号', latitude: 23.02, longitude: 113.75 });
  const venueId = created.venue._id;

  const approved = await call('reviewVenue', { venueId, action: 'approve' }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.venue.status, 'active');

  const updated = await call('updateVenue', {
    venueId, location: { address: '南城区体育路 2 号', latitude: 23.03, longitude: 113.76 }
  }, OPERATOR);
  assert.equal(updated.ok, true, updated.error);
  assert.equal(updated.venue.pendingUpdate.location.address, '南城区体育路 2 号');

  const republished = await call('reviewVenue', { venueId, action: 'approve' }, ADMIN);
  assert.equal(republished.ok, true, republished.error);
  assert.equal(republished.venue.location.address, '南城区体育路 2 号');

  store.venues.push(activeVenue({ _id: 'v-b', name: '近场',
    location: { address: '近场路', latitude: 23.045, longitude: 113.76 } }));
  store.venues.push(activeVenue({ _id: 'v-far', name: '远场',
    location: { address: '远场路', latitude: 24.5, longitude: 113.76 } }));

  const nearby = await call('listNearbyVenues', { latitude: 23.03, longitude: 113.76 }, PLAYER);
  assert.equal(nearby.ok, true, nearby.error);
  assert.deepEqual(nearby.venues.map(x => x._id), [venueId, 'v-b']);
  assert.equal(nearby.radius, 5);

  const wide = await call('listNearbyVenues', { latitude: 23.03, longitude: 113.76, radius: 100 }, PLAYER);
  assert.deepEqual(wide.venues.map(x => x._id), [venueId, 'v-b']);

  const badCoords = await call('listNearbyVenues', { latitude: '23', longitude: 113.75 }, PLAYER);
  assert.equal(badCoords.error, 'BAD_LOCATION');

  const all = await call('listNearbyVenues', { latitude: 23.03, longitude: 113.76 }, PLAYER);
  assert.equal(all.ok, true, all.error);
  assert.deepEqual(all.venues.map(x => x._id), [venueId, 'v-b']);
  assert.equal((await call('listNearbyVenues', {}, PLAYER)).error, 'BAD_LOCATION');
});
