import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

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

function env(initialOpenid = 'o-123') {
  let openid = initialOpenid;
  const calls = [];
  const stops = [];
  const modals = [];
  const toasts = [];
  const previews = [];
  let respond = () => ({ ok: true });
  global.wx = {
    cloud: {
      callFunction({ name, data }) {
        calls.push({ name, data });
        if (name === 'api' && data.action === 'login') {
          return Promise.resolve({ result: { ok: true, openid: 'o-123', player: { _id: 'p-1' } } });
        }
        return Promise.resolve({ result: respond(name, data) });
      },
      getTempFileURL({ fileList }) {
        return Promise.resolve({
          fileList: fileList.map(id => ({ fileID: id, tempFileURL: 'https://tmp.example/' + id.split('/').pop() }))
        });
      }
    },
    stopPullDownRefresh() { stops.push(true); },
    showToast(o) { toasts.push(o); },
    previewImage(o) { previews.push(o); },
    showModal(o) { modals.push(o); if (o.success) o.success({ confirm: true }); }
  };
  global.getApp = () => ({ globalData: { openid } });
  return {
    calls, stops, modals, toasts, previews,
    setResponse(fn) { respond = fn; },
    setOpenid(v) { openid = v; }
  };
}

async function settle() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}

const venue = {
  _id: 'v1', name: '南城篮球馆', courtLabelStyle: 'number',
  entranceNote: '从南门进入，从左到右依次为 1、2、3 号场',
  layoutPhotoId: 'cloud://avatars.7768/avatars/venue-layout/o-123-1.jpg'
};
const courtRows = [
  { _id: 'c1', code: '1', name: '1号场', physicalLabel: '', entranceOrder: 1, status: 'active' },
  { _id: 'c2', code: '2', name: '2号场', physicalLabel: '3号场', entranceOrder: 2, status: 'active' },
  { _id: 'c3', code: '3', name: '3号场', physicalLabel: '', entranceOrder: 3, status: 'disabled' }
];

function manageEnv() {
  const e = env();
  e.setResponse((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [venue] };
    if (data.action === 'listVenueCourts') return { ok: true, venue, courts: courtRows.slice().reverse() };
    return { ok: true };
  });
  return e;
}

test('venue manage lists courts by entranceOrder and renders live booking preview', async () => {
  const e = manageEnv();
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  assert.deepEqual(page.courts.map(c => c._id), ['c1', 'c2', 'c3']);
  assert.deepEqual(page.courts.map(c => c.previewLabel),
    ['1号场', '2号场（现场标牌：3号场）', '3号场']);
  assert.deepEqual(page.previewLines, ['1号场', '2号场（现场标牌：3号场）', '3号场']);
  assert.equal(page.addCode, '4');
  assert.equal(page.venue.entranceNote, '从南门进入，从左到右依次为 1、2、3 号场');
  assert.equal(page.venue.layoutPhotoUrl, 'https://tmp.example/o-123-1.jpg');

  config.onCodeInput.call(page, { currentTarget: { dataset: { index: 0 } }, detail: { value: '5' } });
  assert.equal(page.courts[0].codeDraft, '5');
  assert.equal(page.previewLines[0], '5号场');
  config.onPhysicalInput.call(page, { currentTarget: { dataset: { index: 0 } }, detail: { value: '现场 6 号' } });
  assert.equal(page.courts[0].physicalDraft, '现场 6 号');
  assert.equal(page.previewLines[0], '5号场（现场标牌：现场 6 号）');

  config.onAddPhysicalInput.call(page, { detail: { value: '9号场' } });
  assert.equal(page.addPreview, '4号场（现场标牌：9号场）');
});

test('venue manage wires reorder, save, add, status and delete actions', async () => {
  const e = manageEnv();
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  config.onMoveUp.call(page, { currentTarget: { dataset: { index: 1 } } });
  await settle();
  const reorder = e.calls.find(c => c.data && c.data.action === 'reorderCourts');
  assert.deepEqual(reorder.data.data.orders, [
    { courtId: 'c2', entranceOrder: 1 },
    { courtId: 'c1', entranceOrder: 2 },
    { courtId: 'c3', entranceOrder: 3 }
  ]);

  config.onMoveDown.call(page, { currentTarget: { dataset: { index: 0 } } });
  await settle();
  const reorders = e.calls.filter(c => c.data && c.data.action === 'reorderCourts');
  assert.deepEqual(reorders[1].data.data.orders, [
    { courtId: 'c2', entranceOrder: 1 },
    { courtId: 'c1', entranceOrder: 2 },
    { courtId: 'c3', entranceOrder: 3 }
  ]);

  config.onCodeInput.call(page, { currentTarget: { dataset: { index: 1 } }, detail: { value: '6' } });
  config.onPhysicalInput.call(page, { currentTarget: { dataset: { index: 1 } }, detail: { value: '现场 6 号' } });
  config.onSaveCourt.call(page, { currentTarget: { dataset: { index: 1 } } });
  await settle();
  const save = e.calls.find(c => c.data && c.data.action === 'updateCourt');
  assert.deepEqual(save.data.data, { courtId: 'c2', code: '6', physicalLabel: '现场 6 号' });

  config.onAddCourt.call(page);
  await settle();
  const add = e.calls.find(c => c.data && c.data.action === 'addCourt');
  assert.deepEqual(add.data.data, { venueId: 'v1', code: '4', physicalLabel: '' });

  config.onToggleStatus.call(page, { currentTarget: { dataset: { index: 2 } } });
  await settle();
  const status = e.calls.find(c => c.data && c.data.action === 'setCourtStatus');
  assert.deepEqual(status.data.data, { courtId: 'c3', status: 'active' });

  config.onDeleteCourt.call(page, { currentTarget: { dataset: { index: 2 } } });
  await settle();
  assert.equal(e.modals.length, 1);
  const del = e.calls.find(c => c.data && c.data.action === 'deleteCourt');
  assert.deepEqual(del.data.data, { courtId: 'c3' });
});

test('venue manage shows friendly errors and stops refresh on both paths', async () => {
  const e = manageEnv();
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  e.setResponse((name, data) => data.action === 'updateCourt'
    ? { ok: false, error: 'COURT_NUMBER_LOCKED' }
    : { ok: true, venues: [venue], venue, courts: courtRows });
  config.onSaveCourt.call(page, { currentTarget: { dataset: { index: 1 } } });
  await settle();
  assert.equal(page.error, '该场地已有预约，暂不能调整编号，请先处理预约');

  e.setResponse(() => ({ ok: false, error: 'NOT_VENUE_OPERATOR' }));
  config.onPullDownRefresh.call(page);
  await settle();
  assert.equal(e.stops.length, 1);
  assert.equal(page.error, '只能管理自己负责的场馆');
});

test('venue manage does not request data when unauthenticated', async () => {
  const e = manageEnv();
  e.setOpenid(null);
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  assert.equal(e.calls.length, 0);
  assert.equal(page.authRequired, true);
  assert.match(page.error, /登录/);
  config.onPullDownRefresh.call(page);
  await settle();
  assert.equal(e.stops.length, 1);
});

test('venue detail court headers show paired label only when physical label differs', async () => {
  const e = env();
  e.setResponse(() => ({
    ok: true, venue: Object.assign({}, venue, { status: 'active', photoIds: [] }),
    courts: courtRows.map(c => Object.assign({}, c, { status: 'active' })), slots: []
  }));
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v1', date: '2026-12-29' });
  await settle();
  assert.deepEqual(page.courts.map(c => c.displayLabel),
    ['1号场', '2号场（现场标牌：3号场）', '3号场']);
});
