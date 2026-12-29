import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const pagePath = require.resolve('../miniprogram/pages/venue-explore/venue-explore.js');

const venues = [
  {
    _id: 'v1', name: '天河球馆', claimStatus: 'unclaimed',
    region: { province: '广东省', city: '广州市', district: '天河区' },
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-1.jpg']
  },
  {
    _id: 'v2', name: '西湖球馆', claimStatus: 'claimed',
    region: { province: '浙江省', city: '杭州市', district: '西湖区' },
    location: { address: '西湖路 2 号', latitude: 30.24, longitude: 120.15 },
    photoIds: ['cloud://a/avatars/venues/x-2.jpg']
  }
];

let pageConfig = null;
let locationMode = 'deny';
const calls = [];
const navigations = [];
const tabBar = { data: { selected: -1 }, setData(patch) { Object.assign(this.data, patch); } };
const wxStub = {
  getLocation(opts) {
    if (locationMode === 'deny') opts.fail({ errMsg: 'getLocation:fail auth deny' });
    else opts.success({ latitude: 23.13, longitude: 113.32 });
  },
  cloud: {
    callFunction(opts) {
      calls.push(opts.data);
      const action = opts.data.action;
      const data = opts.data.data || {};
      if (action === 'listAllVenues' || action === 'listNearbyVenues') {
        let rows = venues.filter(v => !data.province || v.region.province === data.province)
          .filter(v => !data.city || v.region.city === data.city)
          .filter(v => !data.district || v.region.district === data.district)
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
  }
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
  assert.deepEqual(p.data.provinceOptions, ['', '广东省', '浙江省']);
  assert.equal('claimStatus' in p.data.venues[0], false);
  assert.deepEqual(Object.keys(p.data.venues[0]).sort(),
    ['_id', 'address', 'name', 'photoId', 'thumbnail']);
  assert.equal(p.data.venues[0].thumbnail, 'https://tmp/cloud://a/avatars/venues/x-1.jpg');
});

test('region picker narrows city and district options and sends filtered cloud action', async () => {
  locationMode = 'deny';
  calls.length = 0;
  const p = makePage();
  p.onLoad();
  await settle();
  p.onRegionChange({ currentTarget: { dataset: { level: 'province' } }, detail: { value: 1 } });
  await settle();
  assert.equal(p.data.province, '广东省');
  assert.deepEqual(p.data.cityOptions, ['', '广州市']);
  assert.deepEqual(p.data.districtOptions, ['', '天河区']);
  assert.deepEqual(calls[calls.length - 1], { action: 'listAllVenues', data: { province: '广东省' } });
  assert.equal(p.data.venues.length, 1);
  assert.equal(p.data.venues[0].name, '天河球馆');

  p.onRegionChange({ currentTarget: { dataset: { level: 'district' } }, detail: { value: 1 } });
  await settle();
  assert.deepEqual(calls[calls.length - 1].data, { province: '广东省', district: '天河区' });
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
