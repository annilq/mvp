import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const pagePath = require.resolve('../miniprogram/pages/venue-explore/venue-explore.js');
const privacy = require('../miniprogram/utils/privacy.js');

const CENTER_KEY = 'themvpis_venue_center_v1';

const venues = [
  {
    _id: 'v1', name: '天河球馆', claimStatus: 'unclaimed',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-1.jpg']
  },
  {
    _id: 'v2', name: '西湖球馆', claimStatus: 'claimed',
    location: { address: '西湖路 2 号', latitude: 23.5, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-2.jpg']
  }
];

let pageConfig = null;
let locationMode = 'allow';
let chosenCenter = { latitude: 23.13, longitude: 113.32 };
const calls = [];
const navigations = [];
const storage = {};
let locationCalls = 0;
const tabBar = { data: { selected: -1 }, setData(patch) { Object.assign(this.data, patch); } };
const wxStub = {
  getLocation(opts) {
    locationCalls += 1;
    if (locationMode === 'deny') opts.fail({ errMsg: 'getLocation:fail auth deny' });
    else opts.success({ latitude: 23.13, longitude: 113.32 });
  },
  chooseLocation(opts) { opts.success(chosenCenter); },
  cloud: {
    callFunction(opts) {
      calls.push(opts.data);
      if (opts.data.action !== 'listNearbyVenues') {
        return Promise.resolve({ result: { ok: false, error: 'UNKNOWN_ACTION' } });
      }
      const data = opts.data.data || {};
      const radius = data.radius || 5;
      const rows = venues
        .map(v => Object.assign({}, v, { distanceKm: v._id === 'v1' ? 0.12 : 41 }))
        .filter(v => v.distanceKm <= radius);
      return Promise.resolve({ result: { ok: true, venues: rows, truncated: false } });
    },
    getTempFileURL(opts) {
      return Promise.resolve({ fileList: opts.fileList.map(f => ({ fileID: f, tempFileURL: 'https://tmp/' + f })) });
    }
  },
  setStorageSync(k, v) { storage[k] = v; },
  getStorageSync(k) { return storage[k]; }
};

wxStub.navigateTo = o => navigations.push(o);

let lastToast = '';
wxStub.showToast = o => { lastToast = o.title; };

globalThis.Page = config => { pageConfig = config; };
globalThis.wx = wxStub;
require(pagePath);
delete globalThis.Page;

function makePage() {
  const p = Object.create(pageConfig);
  p.data = JSON.parse(JSON.stringify(pageConfig.data));
  p.getTabBar = () => tabBar;
  p.setData = function (patch, cb) {
    Object.assign(this.data, patch);
    if (cb) cb();
  };
  return p;
}

const settle = () => new Promise(r => setTimeout(r, 20));

test.beforeEach(() => {
  storage[privacy.STORAGE_KEY] = { version: privacy.POLICY_VERSION, acceptedAt: '2026-12-31T00:00:00.000Z' };
  delete storage[CENTER_KEY];
  locationCalls = 0;
  lastToast = '';
});

test('venue explore marks selected 2 and asks for a map centre without wx.getLocation', async () => {
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(tabBar.data.selected, 2);
  assert.equal(p.data.needsCenter, true);
  assert.equal(locationCalls, 0, 'opening venue explore does not request automatic location');
  assert.equal(p.data.error, '');
  assert.equal(p.data.loading, false);
  assert.deepEqual(p.data.venues, []);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false, 'no venue query without a centre');
});

test('venue explore loads the chosen centre and refreshes when the radius changes', async () => {
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();

  p.applyCenter(chosenCenter);
  await settle();
  assert.equal(p.data.needsCenter, false);
  assert.equal(p.data.latitude, 23.13);
  assert.equal(p.data.longitude, 113.32);
  assert.deepEqual(storage[CENTER_KEY], { latitude: 23.13, longitude: 113.32 });
  assert.deepEqual(calls[calls.length - 1], {
    action: 'listNearbyVenues', data: { latitude: 23.13, longitude: 113.32, radius: 5 }
  });
  assert.equal(p.data.venues.length, 1);
  assert.equal(p.data.venues[0].distanceText, '120 m');
  assert.equal('claimStatus' in p.data.venues[0], false);
  assert.deepEqual(Object.keys(p.data.venues[0]).sort(),
    ['_id', 'address', 'distanceText', 'name', 'photoId', 'thumbnail']);

  p.onRadiusChange({ currentTarget: { dataset: { index: 2 } } });
  await settle();
  assert.equal(p.data.radius, 50);
  assert.deepEqual(calls[calls.length - 1], {
    action: 'listNearbyVenues', data: { latitude: 23.13, longitude: 113.32, radius: 50 }
  });
  assert.equal(p.data.venues.length, 2, 'a wider radius includes the far venue');
  assert.equal(p.data.venues[1].distanceText, '41 km');
});

test('venue explore reuses the cached centre instead of asking for location again', async () => {
  calls.length = 0;
  storage[CENTER_KEY] = { latitude: 23.2, longitude: 113.4 };
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0, 'cached centre does not call wx.getLocation');
  assert.deepEqual(calls[calls.length - 1], {
    action: 'listNearbyVenues', data: { latitude: 23.2, longitude: 113.4, radius: 5 }
  });
});

test('venue explore ignores available device location and keeps the manual map centre flow', async () => {
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(p.data.needsCenter, true);
  assert.equal(pageConfig.onChooseCenter, undefined);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);
  p.applyCenter(chosenCenter);
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(p.data.needsCenter, false);
  assert.deepEqual(calls[calls.length - 1], {
    action: 'listNearbyVenues', data: { latitude: 23.13, longitude: 113.32, radius: 5 }
  });
  assert.equal(p.data.venues[0].thumbnail, 'https://tmp/cloud://a/avatars/venues/x-1.jpg');
});

test('venue explore cards navigate to venue detail by venueId', async () => {
  navigations.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  p.onOpenDetail({ currentTarget: { dataset: { id: 'v1' } } });
  assert.equal(navigations[0].url, '/pages/venue-detail/venue-detail?venueId=v1');
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onOpenDetail"/);
  assert.match(wxml, /data-id="\{\{item\._id\}\}"/);
  assert.match(wxml, /bindtap="onChooseCenter"/, 'denied location offers a map centre action');
  assert.equal(wxml.includes('provinceOptions'), false, 'no province picker remains');
});

test('venue explore does not request location before privacy consent', async () => {
  delete storage[privacy.STORAGE_KEY];
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);

  p.onPrivacyAccepted();
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);
});
