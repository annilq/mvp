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
    _id: 'v1', name: '天河球馆', status: 'active',
    location: { address: '天河路 1 号', latitude: 23.13, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-1.jpg']
  },
  {
    _id: 'v2', name: '西湖球馆', status: 'active',
    location: { address: '西湖路 2 号', latitude: 23.5, longitude: 113.32 },
    photoIds: ['cloud://a/avatars/venues/x-2.jpg']
  },
  {
    _id: 'v3', name: '无坐标球馆', status: 'active',
    location: { address: '路 3 号' },
    photoIds: []
  }
];

let pageConfig = null;
let locationMode = 'allow';
let chosenCenter = { latitude: 23.13, longitude: 113.32 };
const calls = [];
const navigations = [];
const toasts = [];
const storage = {};
let locationCalls = 0;
let cachedCenter;
const tabBar = { data: { selected: -1 }, setData(patch) { Object.assign(this.data, patch); } };
let chosenCenterFail = false;
const wxStub = {
  getLocation(opts) {
    locationCalls += 1;
    if (locationMode === 'deny') opts.fail({ errMsg: 'getLocation:fail auth deny' });
    else if (locationMode === 'fail') opts.fail({ errMsg: 'getLocation:fail timeout' });
    else opts.success({ latitude: 23.13, longitude: 113.32 });
  },
  chooseLocation(opts) {
    if (chosenCenterFail) {
      opts.fail({ errMsg: 'chooseLocation:fail cancel' });
      if (opts.complete) opts.complete();
    } else {
      opts.success(chosenCenter);
      if (opts.complete) opts.complete();
    }
  },
  cloud: {
    callFunction(opts) {
      calls.push(opts.data);
      if (opts.data.action === 'listNearbyVenues') {
        const data = opts.data.data || {};
        const radius = data.radius || 5;
        const rows = venues
          .filter(v => v.location && v.location.latitude)
          .map(v => Object.assign({}, v, { distanceKm: v._id === 'v1' ? 0.12 : 41 }))
          .filter(v => v.distanceKm <= radius);
        return Promise.resolve({ result: { ok: true, venues: rows, truncated: false } });
      }
      if (opts.data.action === 'listVenues') {
        return Promise.resolve({ result: { ok: true, venues, truncated: false } });
      }
      return Promise.resolve({ result: { ok: false, error: 'UNKNOWN_ACTION' } });
    },
    getTempFileURL(opts) {
      return Promise.resolve({ fileList: opts.fileList.map(f => ({ fileID: f, status: 0, tempFileURL: 'https://tmp/' + f })) });
    }
  },
  setStorageSync(k, v) { storage[k] = v; },
  getStorageSync(k) { return k === CENTER_KEY ? cachedCenter : storage[k]; }
};

wxStub.navigateTo = o => navigations.push(o);
wxStub.showToast = o => toasts.push(o.title);
wxStub.stopPullDownRefresh = () => {};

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
  locationMode = 'allow';
  cachedCenter = undefined;
  chosenCenterFail = false;
  chosenCenter = { latitude: 23.13, longitude: 113.32 };
  calls.length = 0;
  navigations.length = 0;
  toasts.length = 0;
});

test('venue explore has two tabs: 附近的场馆 and 全部场馆', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  const markup = wxml.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(markup, /附近的场馆/);
  assert.match(markup, /data-tab="nearby"[^>]*bindtap="onTabChange"/);
  assert.match(markup, /全部场馆/);
  assert.match(markup, /data-tab="all"[^>]*bindtap="onTabChange"/);
  assert.equal(/5 km|20 km|50 km|100 km|radiusOptions/.test(markup), false, 'radius chips are removed');
  assert.equal(pageConfig.data.tab, 'nearby');
});

test('venue explore shows a WeChat map with venue markers and names for nearby venues', async () => {
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(tabBar.data.selected, 2);
  assert.equal(locationCalls, 1);
  assert.equal(p.data.locationStatus, 'located');
  assert.equal(p.data.mapLatitude, 23.13);
  assert.equal(p.data.mapLongitude, 113.32);
  assert.equal(p.data.showLocation, true);
  assert.equal(p.data.markers.length, 2, 'venues without coordinates get no marker');
  assert.equal(p.data.markers[0].id, 1);
  assert.equal(p.data.markers[0].latitude, 23.13);
  assert.equal(p.data.markers[0].longitude, 113.32);
  assert.equal(p.data.markers[0].callout.content, '天河球馆');
  assert.equal(p.data.markers[1].callout.content, '西湖球馆');
  assert.equal(p.data.includePoints.length, 2);
  const lastNearby = calls.filter(c => c.action === 'listNearbyVenues').pop();
  assert.equal(lastNearby.data.radius, 50);
  assert.equal(p.data.filteredNearby.length, 2);
  assert.equal(p.data.filteredNearby[0].distanceText, '120 m');
  assert.equal('claimStatus' in p.data.filteredNearby[0], false);

  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /<map[^>]*markers="\{\{markers\}\}"/);
  assert.match(wxml, /bindmarkertap="onMarkerTap"/);
  assert.match(wxml, /wx:if="\{\{tab==='nearby'\}\}"/);
  assert.match(wxml, /wx:if="\{\{tab==='all'\}\}"/);
});

test('venue explore loads all active venues for the 全部场馆 tab without depending on location', async () => {
  locationMode = 'deny';
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(p.data.locationStatus, 'denied');
  assert.equal(p.data.mapLatitude, '', 'no map without a centre');
  assert.equal(p.data.filteredNearby.length, 0);
  assert.equal(p.data.allVenues.length, 3, 'all venues include ones without coordinates');

  p.onTabChange({ currentTarget: { dataset: { tab: 'all' } } });
  assert.equal(p.data.tab, 'all');
  assert.equal(p.data.loading, false);
  assert.equal(p.data.error, '');
  assert.equal(p.data.filteredAll.length, 3);
  assert.deepEqual(p.data.filteredAll.map(v => v.name).sort(), ['天河球馆', '无坐标球馆', '西湖球馆']);
  assert.equal(calls.some(c => c.action === 'listVenues'), true);
});

test('venue explore searches venues by name inside both tabs', async () => {
  const p = makePage();
  p.onLoad();
  await settle();
  p.onKeywordInput({ detail: { value: '西湖' } });
  assert.equal(p.data.keyword, '西湖');
  assert.deepEqual(p.data.filteredNearby.map(v => v._id), ['v2']);
  assert.deepEqual(p.data.filteredAll.map(v => v._id), ['v2']);
  p.onKeywordInput({ detail: { value: '  无坐标 ' } });
  assert.deepEqual(p.data.filteredAll.map(v => v._id), ['v3'], 'trims spaces');
  assert.deepEqual(p.data.filteredNearby, []);
  p.onKeywordInput({ detail: { value: '不存在' } });
  assert.deepEqual(p.data.filteredAll, []);
  p.onClearKeyword();
  assert.equal(p.data.keyword, '');
  assert.equal(p.data.filteredNearby.length, 2);
  assert.equal(p.data.filteredAll.length, 3);

  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /<input[^>]*bindinput="onKeywordInput"/);
  assert.match(wxml, /placeholder="搜索场馆名称"/);
  assert.ok(wxml.indexOf('class="explore-tabs"') < wxml.indexOf('class="search-box"'), 'search sits under the tabs');
  assert.ok(wxml.indexOf('class="search-box"') < wxml.indexOf('class="list-area"'));
});

test('venue explore reuses the cached centre instead of asking for location again', async () => {
  cachedCenter = { latitude: 23.2, longitude: 113.4 };
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0, 'cached centre does not call wx.getLocation');
  assert.equal(p.data.mapLatitude, 23.2);
  assert.equal(p.data.mapLongitude, 113.4);
  assert.equal(p.data.showLocation, false);
  assert.equal(calls.filter(c => c.action === 'listNearbyVenues').length, 1);
});

test('venue explore falls back to manual map centre when location is denied and refreshes on retry', async () => {
  locationMode = 'deny';
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 1);
  assert.equal(p.data.locationStatus, 'denied');
  assert.equal(p.data.mapLatitude, '');
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);
  assert.equal('23.2' in storage, false);

  chosenCenterFail = true;
  p.onChooseCenter();
  await settle();
  assert.equal(toasts.pop(), '未获取定位，可重试');
  chosenCenterFail = false;
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onChooseCenter"/, 'denied location offers a map centre action');

  p.onChooseCenter();
  await settle();
  assert.equal(p.data.locationStatus, 'located', 'picker should stay usable after a failed pick');
  assert.equal(p.data.mapLatitude, 23.13);
  assert.equal(p.data.showLocation, false);
  assert.deepEqual(storage[CENTER_KEY], { latitude: 23.13, longitude: 113.32 });
  assert.equal(p.data.filteredNearby.length, 2);
  assert.equal(p.data.filteredNearby[0].thumbnail, 'https://tmp/cloud://a/avatars/venues/x-1.jpg');

  locationMode = 'fail';
  p.onRetry();
  await settle();
  assert.equal(locationCalls, 2, 'retry re-attempts device location');
  assert.equal(p.data.locationStatus, 'failed');
});

test('venue explore cards and markers navigate to venue detail by venueId', async () => {
  const p = makePage();
  p.onLoad();
  await settle();
  p.onOpenDetail({ currentTarget: { dataset: { id: 'v1' } } });
  assert.equal(navigations[0].url, '/pages/venue-detail/venue-detail?venueId=v1');
  p.onMarkerTap({ detail: { markerId: 2 } });
  assert.equal(navigations[1].url, '/pages/venue-detail/venue-detail?venueId=v2');
  p.onCalloutTap({ detail: { markerId: 1 } });
  assert.equal(navigations[2].url, '/pages/venue-detail/venue-detail?venueId=v1');
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onOpenDetail"/);
  assert.match(wxml, /data-id="\{\{item\._id\}\}"/);
  assert.equal(wxml.includes('provinceOptions'), false, 'no province picker remains');
});

test('venue explore exposes submit as a bottom-right float button like the home create FAB', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxml'), 'utf8');
  assert.match(wxml, /<view class="fab"[^>]*bindtap="onGoSubmit"[^>]*aria-label="提交新场馆">\+<\/view>/);
  assert.equal(wxml.includes('submit-bar'), false, 'old top submit bar is removed');
  const pageStyle = fs.readFileSync(require.resolve('../miniprogram/pages/venue-explore/venue-explore.wxss'), 'utf8');
  const homeStyle = fs.readFileSync(require.resolve('../miniprogram/pages/index/index.wxss'), 'utf8');
  const rule = style => { const m = style.match(/\.fab \{([^}]*)\}/); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };
  assert.match(rule(pageStyle), /position: fixed; right: var\(--s4\); bottom: 144rpx; bottom: calc\(144rpx \+ env\(safe-area-inset-bottom\)\);/);
  assert.equal(rule(pageStyle), rule(homeStyle), 'FAB style matches the home page create button');

  const p = makePage();
  p.onGoSubmit();
  assert.deepEqual(navigations, [{ url: '/pages/venue-submit/venue-submit' }]);
});

test('venue explore does not request location before privacy consent', async () => {
  delete storage[privacy.STORAGE_KEY];
  const p = makePage();
  p.onLoad();
  await settle();
  assert.equal(locationCalls, 0);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), false);
  assert.equal(calls.some(c => c.action === 'listVenues'), false);

  p.onPrivacyAccepted();
  await settle();
  assert.equal(locationCalls, 1);
  assert.equal(calls.some(c => c.action === 'listNearbyVenues'), true);
  assert.equal(calls.some(c => c.action === 'listVenues'), true);
});

test('app.json declares getLocation for the nearby venue map', () => {
  const app = JSON.parse(fs.readFileSync(require.resolve('../miniprogram/app.json'), 'utf8'));
  assert.ok(app.requiredPrivateInfos.includes('getLocation'));
  assert.ok(app.requiredPrivateInfos.includes('chooseLocation'));
});
