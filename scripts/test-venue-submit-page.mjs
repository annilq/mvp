import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { region as canonicalRegion, regionTree } from './region-fixture.mjs';

const require = createRequire(import.meta.url);

function loadPage(rel) {
  const path = require.resolve(rel);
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

function env(options = {}) {
  const calls = [];
  const uploads = [];
  const deletes = [];
  const toasts = [];
  const navs = [];
  let respond = options.respond || (() => ({ ok: true }));
  let chooseDeny = false;
  const storage = {};

  global.wx = {
    cloud: {
      callFunction({ data }) {
        calls.push(data);
        if (data.action === 'getRegionConfig') {
          return Promise.resolve({ result: { ok: true, tree: regionTree } });
        }
        return Promise.resolve({ result: respond(data.action, data.data) });
      },
      uploadFile({ cloudPath, filePath }) {
        uploads.push({ cloudPath, filePath });
        if (options.uploadFail) return Promise.reject(new Error('upload failed'));
        return Promise.resolve({ fileID: 'cloud://avatars.7768/' + cloudPath });
      },
      deleteFile({ fileList }) {
        deletes.push(fileList.slice());
        return Promise.resolve({ fileList: [] });
      },
      getTempFileURL({ fileList }) {
        return Promise.resolve({
          fileList: fileList.map(f => ({ fileID: f, tempFileURL: 'https://tmp/' + f.split('/').pop() }))
        });
      }
    },
    chooseMedia(opts) { opts.success({ tempFiles: [{ tempFilePath: '/tmp/venue.png' }] }); },
    chooseLocation(opts) {
      if (chooseDeny) opts.fail({ errMsg: 'chooseLocation:fail auth deny' });
      else opts.success({ address: '天河路 8 号', name: '天河体育中心', latitude: 23.13, longitude: 113.32 });
    },
    setStorageSync(k, v) { storage[k] = v; },
    getStorageSync(k) { return storage[k]; },
    showLoading() {},
    hideLoading() {},
    showToast(o) { toasts.push(o.title); },
    navigateBack() { navs.push('back'); },
    navigateTo(o) { navs.push(o.url); }
  };
  global.getApp = () => ({ globalData: { openid: 'o-player' } });
  return {
    calls, uploads, deletes, toasts, navs,
    setResponder(fn) { respond = fn; },
    setChooseDeny(v) { chooseDeny = v; }
  };
}

const settle = () => new Promise(r => setTimeout(r, 20));

async function selectRegion(page, prov = '广东省', city = '广州市', district = '天河区') {
  await page.loadRegions();
  const pick = (list, name) => list.findIndex(x => x.name === name);
  page.onRegionChange({ currentTarget: { dataset: { level: 'province' } },
    detail: { value: pick(page.provinceOptions, prov) } });
  page.onRegionChange({ currentTarget: { dataset: { level: 'city' } },
    detail: { value: pick(page.cityOptions, city) } });
  page.onRegionChange({ currentTarget: { dataset: { level: 'district' } },
    detail: { value: pick(page.districtOptions, district) } });
}

async function fillForm(page) {
  page.setData({
    name: '新球场',
    locationAddress: '新港路 10 号',
    isPaid: true
  });
  await selectRegion(page);
  await page.onChoosePhoto();
  await settle();
}

test('venue-submit uploads one photo, chooses location and submits pending venue payload', async () => {
  const e = env();
  const config = loadPage('../miniprogram/pages/venue-submit/venue-submit.js');
  const p = instance(config);
  config.onLoad.call(p);
  await selectRegion(p);

  config.onChooseLocation.call(p);
  assert.equal(p.locationAddress, '天河路 8 号');
  assert.equal(p.latitude, 23.13);
  assert.equal(p.longitude, 113.32);

  config.onFieldInput.call(p, { currentTarget: { dataset: { field: 'name' } }, detail: { value: '天河球场' } });
  config.onPaidChange.call(p, { detail: { value: true } });
  config.onChoosePhoto.call(p);
  await settle();
  assert.equal(e.uploads.length, 1);
  assert.match(e.uploads[0].cloudPath, /^avatars\/venues\/o-player-\d+-0\.png$/);
  assert.match(p.photoId, /\/avatars\/venues\/o-player-/);

  await config.onSubmit.call(p);
  assert.equal(e.calls.filter(c => c.action === 'submitVenue').length, 1);
  const sent = e.calls.find(c => c.action === 'submitVenue');
  assert.equal(sent.data.name, '天河球场');
  assert.equal(sent.data.isPaid, true);
  assert.deepEqual(sent.data.photoIds, [p.photoId]);
  assert.deepEqual(sent.data.region, canonicalRegion('广东省', '广州市', '天河区'));
  assert.deepEqual(sent.data.location, { address: '天河路 8 号', name: '天河体育中心', latitude: 23.13, longitude: 113.32 });
  assert.equal('pendingUpdate' in sent.data, false);
  assert.deepEqual(e.deletes, [], 'successful submission keeps the committed photo');
  assert.deepEqual(e.navs, ['back']);
});

test('venue-submit falls back to manual address and rolls back photo on upload failure', async () => {
  const e = env({ uploadFail: true });
  e.setChooseDeny(true);
  const config = loadPage('../miniprogram/pages/venue-submit/venue-submit.js');
  const p = instance(config);
  config.onLoad.call(p);
  config.onChooseLocation.call(p);
  assert.match(e.toasts[e.toasts.length - 1], /手工填写地址/);

  config.onFieldInput.call(p, { currentTarget: { dataset: { field: 'locationAddress' } }, detail: { value: '手工地址 1 号' } });
  config.onChoosePhoto.call(p);
  await settle();
  assert.equal(p.photoId, '');
  assert.equal(e.calls.filter(c => c.action === 'submitVenue').length, 0, 'photo upload failure prevents cloud submission');
});

test('venue-submit precheck and submit failure display suspected venue names and distances and roll back photo', async () => {
  const duplicates = [{ _id: 'v1', name: '天河篮球场', distanceM: 42, distanceKm: 0.1 }];
  const e = env({
    respond(action) {
      if (action === 'checkVenueDuplicate') return { ok: true, duplicates, truncated: false };
      if (action === 'submitVenue') return { ok: false, error: 'DUPLICATE_VENUE', duplicates, truncated: true };
      return { ok: true };
    }
  });
  const config = loadPage('../miniprogram/pages/venue-submit/venue-submit.js');
  const p = instance(config);
  config.onLoad.call(p);
  await fillForm(p);
  const photoId = p.photoId;

  await config.onPrecheck.call(p);
  assert.equal(e.calls.filter(c => c.action === 'checkVenueDuplicate').length, 1);
  assert.equal(p.duplicates.length, 1);
  assert.equal(p.duplicates[0].name, '天河篮球场');
  assert.equal(p.duplicates[0].distanceText, '42 m');
  assert.match(p.duplicateWarning, /疑似重复/);

  await config.onSubmit.call(p);
  assert.equal(e.calls[e.calls.length - 1].action, 'submitVenue');
  assert.equal(p.error, '该场馆可能已被添加，请核对已有场馆');
  assert.equal(p.photoId, '', 'failed submission rolls back the uploaded photo');
  assert.deepEqual(e.deletes, [[photoId]]);
  assert.equal(p.duplicates[0].distanceText, '42 m');
  assert.equal(p.truncated, true);
});

test('venue-explore entry navigates to venue-submit', () => {
  const e = env();
  const config = loadPage('../miniprogram/pages/venue-explore/venue-explore.js');
  const p = instance(config);
  config.onGoSubmit.call(p);
  assert.deepEqual(e.navs, ['/pages/venue-submit/venue-submit']);
});

test('admin home shows inline editable player submissions and approves with field corrections', async () => {
  const e = env();
  e.setResponder(action => {
    if (action === 'listVenues') {
      return {
        ok: true, truncated: false,
        venues: [
          {
            _id: 'v-sub', name: '用户提交球场', status: 'pending', source: 'user_submitted',
            submittedBy: 'o-player', createdAt: '2026-12-29T10:00:00Z',
            photoIds: ['cloud://avatars.7768/avatars/venues/o-player-1.png'],
            location: { address: '旧地址', latitude: 23.13, longitude: 113.32 },
            region: canonicalRegion('广东省', '广州市', '天河区'),
            isPaid: true
          },
          { _id: 'v-op', name: '运营者录入', status: 'pending', source: 'operator_created', createdAt: '2026-12-29T10:00:00Z' }
        ]
      };
    }
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/admin/home/home.js');
  const p = instance(config);
  await config.loadRegions.call(p);
  await config.loadVenues.call(p);
  assert.equal(p.submittedVenues.length, 1);
  assert.equal(p.submittedVenues[0].draft.name, '用户提交球场');
  assert.equal(p.submittedVenues[0].draft.isPaid, true);

  config.onSubmittedFieldInput.call(p, {
    currentTarget: { dataset: { id: 'v-sub', field: 'name' } }, detail: { value: '核定后的球场' }
  });
  config.onSubmittedFieldInput.call(p, {
    currentTarget: { dataset: { id: 'v-sub', field: 'address' } }, detail: { value: '核定地址 2 号' }
  });
  config.onSubmittedPaidChange.call(p, { currentTarget: { dataset: { id: 'v-sub' } }, detail: { value: false } });

  await config.onApproveSubmitted.call(p, { currentTarget: { dataset: { id: 'v-sub' } } });
  const review = e.calls.find(c => c.action === 'reviewVenue');
  assert.ok(review, 'approving with inline edits calls reviewVenue');
  assert.equal(review.data.venueId, 'v-sub');
  assert.equal(review.data.action, 'approve');
  assert.equal(review.data.fields.name, '核定后的球场');
  assert.equal(review.data.fields.isPaid, false);
  assert.equal(review.data.fields.location.address, '核定地址 2 号');
  assert.equal(review.data.fields.location.latitude, 23.13);
  assert.deepEqual(review.data.fields.region, canonicalRegion('广东省', '广州市', '天河区'));
  assert.equal('photoIds' in review.data.fields, false, 'unchanged player photo stays owned by submitter');

  config.onOpenVenueReject.call(p, { currentTarget: { dataset: { id: 'v-sub', name: '用户提交球场' } } });
  config.onVenueRejectReason.call(p, { detail: { value: '重复场馆' } });
  await config.onConfirmVenueReject.call(p);
  const reject = e.calls.filter(c => c.action === 'reviewVenue').pop();
  assert.equal(reject.data.action, 'reject');
  assert.equal(reject.data.reason, '重复场馆');

  config.patchSubmittedDraft.call(p, 'v-sub', { photoId: 'cloud://avatars.7768/avatars/venues/o-admin-99.png' });
  await config.onApproveSubmitted.call(p, { currentTarget: { dataset: { id: 'v-sub' } } });
  const withPhoto = e.calls.filter(c => c.action === 'reviewVenue').pop();
  assert.deepEqual(withPhoto.data.fields.photoIds, ['cloud://avatars.7768/avatars/venues/o-admin-99.png']);
});

test('client api maps new error codes and carries structured duplicate details', async () => {
  const e = env();
  const api = require('../miniprogram/utils/api.js');
  assert.equal(api.friendlyError('BAD_IS_PAID'), '请选择是否收费');
  assert.equal(api.friendlyError('DUPLICATE_VENUE'), '该场馆可能已被添加，请核对已有场馆');
  assert.equal(api.errorCode('DUPLICATE_VENUE'), 'DUPLICATE_VENUE');
  e.setResponder(() => ({
    ok: false, error: 'DUPLICATE_VENUE',
    duplicates: [{ _id: 'v1', name: '天河篮球场', distanceM: 42 }], truncated: true
  }));
  await assert.rejects(api.call('submitVenue', {}), err => {
    assert.equal(err.code, 'DUPLICATE_VENUE');
    assert.equal(err.duplicates[0].name, '天河篮球场');
    assert.equal(err.truncated, true);
    return true;
  });
});
