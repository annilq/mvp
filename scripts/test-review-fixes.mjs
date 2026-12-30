import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { region as canonicalRegion, regionTree } from './region-fixture.mjs';

const require = createRequire(import.meta.url);
const helpers = require('../miniprogram/cloudfunctions/api/helpers.js');
const courts = require('../miniprogram/cloudfunctions/api/courts.js');
const operatorApp = require('../miniprogram/cloudfunctions/api/operator-application.js');

const root = '../miniprogram/';
const source = rel => fs.readFileSync(require.resolve(root + rel), 'utf8');

function loadPage(rel) {
  const path = require.resolve(root + rel);
  delete require.cache[path];
  let config;
  global.Page = c => { config = c; };
  require(path);
  delete global.Page;
  return config;
}

function instance(config) {
  const page = Object.assign({}, config.data, config);
  page.data = page;
  page.setData = function (patch, cb) {
    Object.assign(this, patch);
    if (cb) cb.call(this);
  };
  return page;
}

function pageEnv(respond) {
  const calls = [];
  global.wx = {
    cloud: {
      callFunction({ data }) {
        calls.push(data);
        if (data.action === 'getRegionConfig') {
          return Promise.resolve({ result: { ok: true, tree: regionTree } });
        }
        return Promise.resolve({ result: respond(data.action, data.data) });
      },
      uploadFile() { return Promise.resolve({ fileID: 'cloud://avatars.7768/avatars/venues/o-1-1.jpg' }); },
      deleteFile() { return Promise.resolve({ fileList: [] }); },
      getTempFileURL({ fileList }) {
        return Promise.resolve({ fileList: fileList.map(f => ({ fileID: f, tempFileURL: 'https://tmp/' + f })) });
      }
    },
    chooseMedia(opts) { opts.success({ tempFiles: [{ tempFilePath: '/tmp/venue.png' }] }); },
    setStorageSync() {}, getStorageSync() { return undefined; },
    showLoading() {}, hideLoading() {}, showToast() {}, showModal() {},
    navigateBack() {}, navigateTo() {}, stopPullDownRefresh() {}
  };
  global.getApp = () => ({ globalData: { openid: 'o-1' } });
  return calls;
}

const settle = () => new Promise(r => setTimeout(r, 20));

test('shared helper module centralizes pure helpers used across cloud api modules', () => {
  for (const name of ['sortByEntranceOrder', 'requireVenueManager', 'formatCourtLabel',
    'validCoords', 'haversineKm', 'text', 'optionalText', 'fail', 'pad2']) {
    assert.equal(typeof helpers[name], 'function', name);
  }
  assert.throws(() => helpers.fail('TOKEN'), /^Error: TOKEN$/);
  assert.equal(helpers.pad2(9), '09');
  assert.equal(helpers.text('  abc  ', 5, 'BAD'), 'abc');
  assert.equal(helpers.text('  abc  '), 'abc');
  assert.throws(() => helpers.text('abcdef', 5, 'BAD'), /^Error: BAD$/);
  assert.equal(helpers.optionalText('', 5, 'BAD'), '');
  assert.equal(helpers.validCoords(23.13, 113.32), true);
  assert.equal(helpers.validCoords(91, 0), false);
  assert.ok(helpers.haversineKm(23.13, 113.32, 23.1305, 113.32) > 0);
  assert.equal(helpers.formatCourtLabel({ code: '2', name: '2号场', physicalLabel: '3号场' }, 'number'),
    '2号场（现场标牌：3号场）');
  assert.deepEqual(helpers.sortByEntranceOrder([{ _id: 'b', entranceOrder: 2 }, { _id: 'a', entranceOrder: 1 }])
    .map(c => c._id), ['a', 'b']);
  const auth = require('../miniprogram/cloudfunctions/api/auth.js');
  return auth.resolveCapabilities('oviRfxixLa2JBTtS1R9NveiM9I0A', {
    where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [] }) }) })
  }).then(caps => {
    assert.equal(caps.isOperator, true);
    return helpers.requireVenueManager({
      roles: { where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [] }) }) }) }
    }, { _id: 'v1' }, 'oviRfxixLa2JBTtS1R9NveiM9I0A');
  }).then(caps => {
    assert.equal(caps.isOperator, true);
    return assert.rejects(() => helpers.requireVenueManager({
      roles: { where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [] }) }) }) }
    }, { _id: 'v1' }, 'other'), /^Error: NOT_VENUE_OPERATOR$/);
  });
});

test('cloud api modules delegate to helpers and keep renamed aliases', async () => {
  for (const name of ['announcements.js', 'auth.js', 'session-meta.js', 'operator-application.js',
    'courts.js', 'venues.js', 'slots.js', 'reservations.js', 'venue-duplicate.js', 'index.js']) {
    assert.match(source('cloudfunctions/api/' + name), /require\('\.\/helpers'\)/, name);
  }
  assert.equal(source('cloudfunctions/api/operator-application.js').includes('normalizeApplication'), false);
  assert.equal(typeof operatorApp.normalizeOperatorApplication, 'function');
  assert.equal(source('cloudfunctions/api/index.js').includes('if (action === \'listAdminLogs\')'), false);
  assert.match(source('pages/operator/venue-manage/venue-manage.wxml'), /bindtap="loadPending"/);
  assert.match(source('pages/operator/venue-manage/venue-manage.wxml'), /bindtap="loadDaySlots"/);
  assert.equal(source('pages/operator/venue-manage/venue-manage.wxml').includes('listAdminLogs'), false);
  assert.equal(source('pages/admin/home/home.wxml').includes('取消预约日志'), false);
});

test('reorderCourts accepts only object orders without the speculative string branch', async () => {
  const collections = {
    venues: { where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [{ _id: 'v1' }] }) }) }) },
    courts: { where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [
      { _id: 'c1', venueId: 'v1', entranceOrder: 1 }, { _id: 'c2', venueId: 'v1', entranceOrder: 2 }
    ] }) }) }) },
    roles: { where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [] }) }) }) }
  };
  await assert.rejects(() => courts.reorderCourts(collections, {
    venueId: 'v1', orders: ['c2', 'c1']
  }, 'oviRfxixLa2JBTtS1R9NveiM9I0A'), /^Error: COURT_NOT_FOUND$/);
});

test('venue-apply and venue-submit expose retry controls that resubmit after a failed submit', async () => {
  let shouldFail = true;
  const failResponse = { ok: false, error: 'REQUEST_FAILED' };
  let calls = pageEnv((action, data) => {
    if (shouldFail && (action === 'applyVenueOperator' || action === 'submitVenue')) return failResponse;
    return { ok: true };
  });

  const applyConfig = loadPage('pages/venue-apply/venue-apply.js');
  const apply = instance(applyConfig);
  apply.setData({ contactName: '张三', contactPhone: '13800138000' });
  apply.onSubmit();
  await settle();
  assert.match(apply.error, /请求未完成/);
  assert.equal(calls.filter(c => c.action === 'applyVenueOperator').length, 1);
  shouldFail = false;
  apply.onRetry();
  await settle();
  assert.equal(apply.error, '');
  assert.equal(apply.submitted, true);
  assert.equal(calls.filter(c => c.action === 'applyVenueOperator').length, 2);
  assert.match(source('pages/venue-apply/venue-apply.wxml'), /bindtap="onRetry"/);

  shouldFail = true;
  calls = pageEnv((action, data) => {
    if (shouldFail && action === 'submitVenue') return failResponse;
    return { ok: true };
  });
  const submitConfig = loadPage('pages/venue-submit/venue-submit.js');
  const submit = instance(submitConfig);
  submit.setData(Object.assign({
    name: '新场馆', photoId: 'cloud://avatars.7768/avatars/venues/o-1-1.jpg',
    locationAddress: '体育路 1 号'
  }, canonicalRegion('广东省', '广州市', '天河区')));
  await submit.onSubmit();
  await settle();
  assert.match(submit.error, /请求未完成/);
  assert.equal(calls.filter(c => c.action === 'submitVenue').length, 1);
  shouldFail = false;
  await submit.onChoosePhoto();
  await settle();
  await submit.onRetry();
  await settle();
  assert.equal(calls.filter(c => c.action === 'submitVenue').length, 2);
  assert.match(source('pages/venue-submit/venue-submit.wxml'), /bindtap="onRetry"/);
});

test('pre-existing scoring and match logic in api/index.js remains untouched', () => {
  const index = source('cloudfunctions/api/index.js');
  assert.match(index, /finishedIds = old\.filter\(m => m\.ended\)\.map\(m => m\._id\);/);
  assert.match(index, /ended: false[\s\S]*?active: true/);
});
