import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const calls = [];
const pending = [];
let nextMock = [];
let pageConfig;
global.wx = {
  cloud: {
    callFunction({ data }) {
      calls.push(data);
      const reply = nextMock.shift();
      if (reply) return Promise.resolve({ result: Object.assign({ ok: true }, reply) });
      return new Promise(resolve => pending.push(resolve));
    }
  }
};
global.getApp = () => ({ globalData: {} });
global.Page = config => { pageConfig = config; };
require('../miniprogram/pages/index/index.js');
delete global.Page;

function page() {
  const instance = Object.create(pageConfig);
  instance.data = JSON.parse(JSON.stringify(pageConfig.data));
  instance.setData = (patch, cb) => {
    Object.assign(instance.data, patch);
    if (cb) cb();
  };
  return instance;
}

function resolveNext(result) {
  const resolve = pending.shift();
  assert.ok(resolve, 'a cloud request should be pending');
  resolve({ result: Object.assign({ ok: true }, result) });
}

test('dashboard caches successful data and banner calls share an in-flight request', async () => {
  const instance = page();
  const firstDashboard = instance.loadDashboard();
  assert.equal(calls[0].action, 'getDashboard');
  resolveNext({ stats: { matches: 1 }, years: [2026], sessions: [] });
  await firstDashboard;
  await instance.loadDashboard();
  assert.equal(calls.filter(call => call.action === 'getDashboard').length, 1);

  const firstBanner = instance.loadBanner();
  const secondBanner = instance.loadBanner(true);
  assert.equal(calls.filter(call => call.action === 'getAnnouncementBanner').length, 1);
  resolveNext({ banners: [] });
  await Promise.all([firstBanner, secondBanner]);
  calls.length = 0;
});

test('creating a session guards double taps and ignores a late venue-list response', async () => {
  const instance = page();
  calls.length = 0;
  nextMock = [
    { venues: [] },
    { session: { _id: 'new-session' }, banners: [] }
  ];
  const toast = [];
  const routes = [];
  global.wx.showLoading = () => {};
  global.wx.hideLoading = () => {};
  global.wx.showToast = opts => toast.push(opts.title);
  global.wx.navigateTo = opts => routes.push(opts.url);
  instance.data.venues = [{ _id: 'v1', name: '旧场馆' }];
  instance.data.venueMode = 'venue';
  instance.data.venueId = 'v1';
  const venueReload = instance.loadActiveVenues();
  const first = instance.onCreate();
  await Promise.resolve();
  assert.equal(instance.data.creating, true);
  assert.equal(instance.data.createOpen, false);
  assert.equal(instance.onCreate(), undefined);
  assert.equal(calls.filter(call => call.action === 'createSession').length, 1);
  assert.equal(calls.find(call => call.action === 'createSession').data.venueId, 'v1');
  assert.deepEqual(routes, []);
  await first;
  assert.equal(instance.data.creating, false);
  assert.deepEqual(routes, ['/pages/session/session?id=new-session']);
  assert.deepEqual(toast, []);
  await venueReload;
  assert.deepEqual(instance.data.venues, [{ _id: 'v1', name: '旧场馆' }]);
});

test('new session starts with self teams and the first active venue selected', async () => {
  const instance = page();
  calls.length = 0;
  global.wx.showLoading = () => {};
  global.wx.hideLoading = () => {};
  const first = instance.onOpenCreate();
  assert.equal(instance.data.assignMode, 'self');
  assert.equal(instance.data.venueMode, 'venue');
  assert.deepEqual(instance.data.assignModeOptions.map(option => [option.label, option.value]),
    [['自选队伍', 'self'], ['队长选人', 'captain']]);
  assert.equal(instance.data.venueLoading, true);
  resolveNext({ venues: [
    { _id: 'v-off', name: '已下线', status: 'disabled' },
    { _id: 'v-first', name: '首选场馆', status: 'active' },
    { _id: 'v-next', name: '下一个场馆', status: 'active' }
  ] });
  await first;
  assert.deepEqual(instance.data.venueNames, ['首选场馆', '下一个场馆']);
  assert.equal(instance.data.venueId, 'v-first');
  assert.equal(instance.data.venueName, '首选场馆');
  assert.equal(instance.data.venueIndex, 0);
  assert.equal(instance.data.venueLoading, false);
  instance.onMode({ currentTarget: { dataset: { mode: 'captain' } } });
  instance.onVenuePick({ detail: { value: 1 } });
  assert.equal(instance.data.venueId, 'v-next');
  const reopened = instance.onOpenCreate();
  assert.equal(instance.data.assignMode, 'self');
  assert.equal(instance.data.venueMode, 'venue');
  assert.equal(instance.data.venueId, '');
  resolveNext({ venues: [] });
  await reopened;
  assert.equal(instance.data.venueId, '');
  assert.equal(instance.data.venueLoading, false);
});
