import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const calls = [];
const pending = [];
let pageConfig;
global.wx = {
  cloud: {
    callFunction({ data }) {
      calls.push(data);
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
});
