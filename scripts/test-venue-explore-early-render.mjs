import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const privacy = require('../miniprogram/utils/privacy.js');
const storage = {
  [privacy.STORAGE_KEY]: { version: privacy.POLICY_VERSION, acceptedAt: '2026-12-31T00:00:00.000Z' },
  themvpis_venue_center_v1: { latitude: 23.13, longitude: 113.32 }
};
let releaseTempUrls;
let pageConfig;

global.wx = {
  getStorageSync(key) { return storage[key]; },
  setStorageSync(key, value) { storage[key] = value; },
  cloud: {
    callFunction() {
      return Promise.resolve({ result: { ok: true, venues: [
        { _id: 'v1', name: '天河球馆', location: { address: '天河路 1 号' },
          photoIds: ['cloud://bucket/venue.jpg'], distanceKm: 0.12 }
      ], truncated: false } });
    },
    getTempFileURL() {
      return new Promise(resolve => { releaseTempUrls = resolve; });
    }
  }
};
global.getApp = () => ({ globalData: {} });
global.Page = config => { pageConfig = config; };
require('../miniprogram/pages/venue-explore/venue-explore.js');
delete global.Page;

function page() {
  const instance = Object.create(pageConfig);
  instance.data = JSON.parse(JSON.stringify(pageConfig.data));
  instance.getTabBar = () => ({ setData() {} });
  instance.setData = patch => Object.assign(instance.data, patch);
  return instance;
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('venue cards appear before getTempFileURL resolves', async () => {
  const instance = page();
  instance.onLoad();
  await flush();
  await flush();
  assert.equal(instance.data.venues.length, 1);
  assert.equal(instance.data.loading, false);
  assert.equal(instance.data.venues[0].thumbnail, '');
  releaseTempUrls({ fileList: [{ fileID: 'cloud://bucket/venue.jpg', tempFileURL: 'https://temp/venue.jpg' }] });
  await flush();
  assert.equal(instance.data.venues[0].thumbnail, 'https://temp/venue.jpg');
});
