import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { region as canonicalRegion, regionTree } from './region-fixture.mjs';

const require = createRequire(import.meta.url);
const pagePath = require.resolve('../miniprogram/pages/venue-explore/venue-explore.js');
const privacy = require('../miniprogram/utils/privacy.js');

const gz = canonicalRegion('广东省', '广州市', '天河区');
const hz = canonicalRegion('浙江省', '杭州市', '西湖区');
const venues = [
  {
    _id: 'v1', name: '天河球馆', claimStatus: 'unclaimed',
    region: gz,
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-1.jpg']
  },
  {
    _id: 'v2', name: '西湖球馆', claimStatus: 'claimed',
    region: hz,
    location: { address: '西湖路 2 号', latitude: 30.24, longitude: 120.15 },
    photoIds: ['cloud://a/avatars/venues/x-2.jpg']
  }
];

let pageConfig = null;
let locationMode = 'deny';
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
  cloud: {
    callFunction(opts) {
      calls.push(opts.data);
      const action = opts.data.action;
      const data = opts.data.data || {};
      if (action === 'getRegionConfig') {
        return Promise.resolve({ result: { ok: true, tree: regionTree } });
      }
      if (action === 'listAllVenues' || action === 'listNearbyVenues') {
        let rows = venues
          .filter(v => !data.provinceCode || v.region.provinceCode === data.provinceCode)
          .filter(v => !data.cityCode || v.region.cityCode === data.cityCode)
          .filter(v => !data.districtCode || v.region.districtCode === data.districtCode)
          .map(v => Object.assign({}, v,
            action === 'listNearbyVenues' ? { distanceKm: v._id === 'v1' ? 0.12 : 1200 } : {}));
        if (action === 'listNearbyVenues') rows = rows.filter(v => v.distanceKm <= (data.radius || 5));
        return Promise.resolve({ result: { ok: true, venues: rows, truncated: false } });
      }
      return Promise.resolve({ result: { ok: false, error: 'UNKNOWN_ACTION' } });
    },
    getTempFileURL(opts) {
      return Promise.resolve({ fileList: opts.fileList.map(f => ({ fileID: f, tempFileURL: 'https://tmp/' + f })) });
    }
  },
  setStorageSync(k, v) { storage[k] = v; },
  getStorageSync(k) { return storage[k]; }
};

wxStub.navigateTo = o => navigations.push(o);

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
  locationCalls = 0;
});

test('venue explore sets selected 2 and falls back to region selection on location denial', async () => {
  locationMode = 'deny';
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(tabBar.data.selected, 2);
  assert.equal(p.data.subTab, 'all');
  assert.match(p.data.locationHint, /定位权限/);
  assert.equal(p.data.error, '');
  assert.equal(p.data.venues.length, 2);
  assert.equal(p.data.provinceOptions.length, 32);
  assert.equal(p.data.provinceOptions[0].name, '全部省份');
  assert.equal(p.data.province, '', 'default picker shows 全部省份 instead of the first province');
  assert.equal(p.data.city, '');
  assert.equal(p.data.district, '');
  assert.equal('claimStatus' in p.data.venues[0], false);
  assert.deepEqual(Object.keys(p.data.venues[0]).sort(),
    ['_id', 'address', 'name', 'photoId', 'thumbnail']);
  assert.equal(p.data.venues[0].thumbnail, 'https://tmp/cloud://a/avatars/venues/x-1.jpg');
});

test('region picker narrows city and district options from canonical config and sends code filters', async () => {
  locationMode = 'deny';
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  const pIdx = p.data.provinceOptions.findIndex(x => x.code === gz.provinceCode);
  p.onRegionChange({ currentTarget: { dataset: { level: 'province' } }, detail: { value: pIdx } });
  await settle();
  assert.equal(p.data.province, '广东省');
  assert.equal(p.data.cityOptions[0].name, '全部城市');
  assert.ok(p.data.cityOptions.some(x => x.name === '广州市'));
  assert.ok(p.data.cityOptions.some(x => x.code === gz.cityCode));
  assert.equal(p.data.districtOptions.length, 1);
  assert.deepEqual(calls[calls.length - 1], { action: 'listAllVenues', data: { provinceCode: gz.provinceCode } });
  assert.equal(p.data.venues.length, 1);
  assert.equal(p.data.venues[0].name, '天河球馆');

  const cIdx = p.data.cityOptions.findIndex(x => x.code === gz.cityCode);
  p.onRegionChange({ currentTarget: { dataset: { level: 'city' } }, detail: { value: cIdx } });
  await settle();
  assert.ok(p.data.districtOptions.some(x => x.code === gz.districtCode));
  const dIdx = p.data.districtOptions.findIndex(x => x.code === gz.districtCode);
  p.onRegionChange({ currentTarget: { dataset: { level: 'district' } }, detail: { value: dIdx } });
  await settle();
  assert.deepEqual(calls[calls.length - 1].data, {
    provinceCode: gz.provinceCode, cityCode: gz.cityCode, districtCode: gz.districtCode
  });
  assert.equal(p.data.venues.length, 1);
});

test('nearby sub-tab requests 5 km radius and renders distance without claim status', async () => {
  locationMode = 'allow';
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(p.data.subTab, 'nearby');
  assert.deepEqual(calls[calls.length - 1], {
    action: 'listNearbyVenues', data: { radius: 5, latitude: 23.13, longitude: 113.32 }
  });
  assert.equal(p.data.venues.length, 1);
  assert.equal(p.data.venues[0].distanceText, '120 m');
  assert.equal('claimStatus' in p.data.venues[0], false);
});

test('venue explore cards navigate to venue detail by venueId', async () => {
  locationMode = 'allow';
  navigations.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  p.onOpenDetail({ currentTarget: { dataset: { id: 'v1' } } });
  assert.equal(navigations[0].url, '/pages/venue-detail/venue-detail?venueId=v1');
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onOpenDetail"/);
  assert.match(wxml, /data-id="\{\{item\._id\}\}"/);
});

test('venue explore does not request location before privacy consent', async () => {
  delete storage[privacy.STORAGE_KEY];
  locationMode = 'allow';
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);

  p.onPrivacyAccepted();
  await settle();
  assert.equal(locationCalls, 1);
  assert.ok(calls.some(c => c.action === 'listNearbyVenues'));
});
