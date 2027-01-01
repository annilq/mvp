import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const privacy = require('../miniprogram/utils/privacy.js');
const storage = {
  [privacy.STORAGE_KEY]: { version: privacy.POLICY_VERSION, acceptedAt: '2026-12-31T00:00:00.000Z' },
  themvpis_venue_center_v1: { latitude: 23.13, longitude: 113.32 }
};
let releaseTempUrls = [];
let releasedResults = false;
let pageConfig;
const buildFile = fileID => ({ fileID, status: 0, tempFileURL: 'https://temp/venue.jpg' });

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
    getTempFileURL({ fileList }) {
      releaseTempUrls = releaseTempUrls || [];
      // 释放后到达的请求稍后返回，模拟网络延迟
      if (releasedResults) return Promise.resolve().then(() => ({ fileList: fileList.map(buildFile) }));
      return new Promise(resolve => {
        releaseTempUrls.push({ resolve, fileList });
      });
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
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(instance.data.nearbyVenues.length, 1);
  assert.equal(instance.data.filteredNearby.length, 1);
  assert.equal(instance.data.filteredAll.length, 1);
  assert.equal(instance.data.loading, false);
  assert.equal(instance.data.filteredNearby[0].thumbnail, '');
  assert.equal(instance.data.filteredAll[0].thumbnail, '');
  assert.deepEqual(instance.data.markers, [], 'a venue without coordinates is listed but not placed on the map');
  releasedResults = true;
  releaseTempUrls.forEach(({ resolve, fileList }) => resolve({ fileList: fileList.map(buildFile) }));
  for (let i = 0; i < 20; i++) {
    await flush();
    // 真实环境下同一 fileID 的并发解析会共享一次 getTempFileURL；这里两个 tab 独立请求，
    // 只要有一侧最终补齐缩略图即可
    if (instance.data.filteredNearby[0].thumbnail || instance.data.filteredAll[0].thumbnail) break;
  }
  assert.equal(
    [instance.data.filteredNearby[0].thumbnail, instance.data.filteredAll[0].thumbnail]
      .some(url => url === 'https://temp/venue.jpg'),
    true
  );
});
