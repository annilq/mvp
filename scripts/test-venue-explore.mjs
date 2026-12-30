import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { region } from './region-fixture.mjs';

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
  region: region(),
  openRules: [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }],
  entranceNote: '从南门进入，从左到右依次为 1、2、3、4 号场'
});

const store = {};
const context = { OPENID: PLAYER };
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
      command: { remove: () => REMOVE },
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
    region: region(),
    location: { address: '体育路 1 号', latitude: 23.0, longitude: 113.0 },
    photoIds: [photo(0)],
    pendingUpdate: null
  }, patch);
}

test('region validation accepts complete region and rejects partial or invalid values', () => {
  resetStore();
  assert.deepEqual(v.validateRegion(region()), region());
  assert.throws(() => v.validateRegion({ province: '广东省', city: '广州市' }), /^Error: BAD_REGION$/);
  assert.throws(() => v.validateRegion(null), /^Error: BAD_REGION$/);
  assert.throws(() => v.validateRegion({ province: '广东省', city: '广州市', district: '不存在区' }), /^Error: BAD_REGION$/);

  assert.equal(v.buildUpdateData({ region: region('浙江省', '杭州市', '西湖区') },
    { _id: 'v1', status: 'active', region: region() }, new Date(), remove, OPERATOR)
    .region.city, '杭州市');
  assert.throws(() => v.buildUpdateData({ region: { province: '浙江省' } },
    { _id: 'v1', status: 'active' }, new Date(), remove, OPERATOR), /^Error: BAD_REGION$/);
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
});

test('all-venue builder filters by province, city and district and ignores pendingUpdate', () => {
  const rows = [
    activeVenue({ _id: 'gz-th', region: region('广东省', '广州市', '天河区'), pendingUpdate: { name: '待审名' } }),
    activeVenue({ _id: 'gz-yx', region: region('广东省', '广州市', '越秀区') }),
    activeVenue({ _id: 'sz-ns', region: region('广东省', '深圳市', '南山区') }),
    activeVenue({ _id: 'hz-xh', region: region('浙江省', '杭州市', '西湖区') }),
    activeVenue({ _id: 'hidden', status: 'disabled', region: region('广东省', '广州市', '天河区') })
  ];
  const all = v.buildAllResult(rows, {});
  assert.equal(all.venues.length, 4);
  assert.equal(all.venues.find(x => x._id === 'gz-th').name, '基准球馆');
  assert.equal('pendingUpdate' in all.venues.find(x => x._id === 'gz-th'), false);
  assert.deepEqual(v.buildAllResult(rows, { province: '广东省' }).venues.map(x => x._id), ['gz-th', 'gz-yx', 'sz-ns']);
  assert.deepEqual(v.buildAllResult(rows, { province: '广东省', city: '广州市' }).venues.map(x => x._id), ['gz-th', 'gz-yx']);
  assert.deepEqual(v.buildAllResult(rows, { province: '广东省', city: '广州市', district: '天河区' }).venues.map(x => x._id), ['gz-th']);
});

test('cloud dispatcher stores region on create and serves nearby and filtered all lists', async () => {
  resetStore();
  const forbidden = await call('createVenue', Object.assign({}, validInput(),
    { region: { province: '广东省' } }), OPERATOR);
  assert.equal(forbidden.error, 'BAD_REGION');

  const created = await call('createVenue', validInput(), OPERATOR);
  assert.equal(created.ok, true, created.error);
  assert.deepEqual(created.venue.region, region());
  const venueId = created.venue._id;

  const updated = await call('updateVenue', { venueId, region: region('广东省', '深圳市', '南山区') }, OPERATOR);
  assert.equal(updated.ok, true, updated.error);
  assert.deepEqual(updated.venue.region, region('广东省', '深圳市', '南山区'));
  assert.equal('region' in (updated.venue.pendingUpdate || {}), false);

  const approved = await call('reviewVenue', { venueId, action: 'approve' }, ADMIN);
  assert.equal(approved.ok, true, approved.error);
  store.venues.push(activeVenue({ _id: 'v-b', name: '近场',
    region: region('广东省', '广州市', '天河区'),
    location: { address: '近场路', latitude: 23.005, longitude: 113.75 } }));

  const nearby = await call('listNearbyVenues', { latitude: 23.0, longitude: 113.75 }, PLAYER);
  assert.equal(nearby.ok, true, nearby.error);
  assert.deepEqual(nearby.venues.map(x => x._id), ['v-b', venueId]);
  assert.ok(nearby.venues[0].distanceKm > 0.5 && nearby.venues[0].distanceKm < 0.6);
  assert.equal(nearby.truncated, false);

  const badCoords = await call('listNearbyVenues', { latitude: '23', longitude: 113.75 }, PLAYER);
  assert.equal(badCoords.error, 'BAD_LOCATION');

  const all = await call('listAllVenues', { province: '广东省', city: '深圳市' }, PLAYER);
  assert.equal(all.ok, true, all.error);
  assert.deepEqual(all.venues.map(x => x._id), [venueId]);
  assert.equal(all.truncated, false);
  assert.equal((await call('listAllVenues', { province: '广东省', city: '深圳市', district: '南山区' }, PLAYER)).venues.length, 1);
  assert.equal((await call('listAllVenues', {}, PLAYER)).venues.length, 2);
});
