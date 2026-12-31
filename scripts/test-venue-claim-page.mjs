import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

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

function env(capabilities) {
  let openid = 'o-operator';
  const calls = [];
  const navs = [];
  const toasts = [];
  let respond = () => ({ ok: true });
  global.wx = {
    cloud: {
      callFunction({ name, data }) {
        calls.push({ name, data });
        if (name === 'api' && data.action === 'login') {
          return Promise.resolve({ result: { ok: true, openid, player: { _id: 'p-1' } } });
        }
        return Promise.resolve({ result: respond(name, data) });
      },
      getTempFileURL({ fileList }) {
        return Promise.resolve({
          fileList: fileList.map(id => ({ fileID: id, tempFileURL: 'https://tmp.example/' + id.split('/').pop() }))
        });
      }
    },
    stopPullDownRefresh() {},
    showToast(o) { toasts.push(o); },
    showLoading() {},
    hideLoading() {},
    navigateTo(o) { navs.push(o); }
  };
  global.getApp = () => ({ globalData: { openid } });
  return {
    calls, navs, toasts,
    setResponse(fn) { respond = fn; },
    setOpenid(v) { openid = v; },
    capabilities: capabilities || { isOperator: false, isVenueOperator: true, venueIds: [] }
  };
}

async function settle() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}

const venueDoc = patch => Object.assign({
  _id: 'v-claim', name: '收费球馆', status: 'active', isPaid: true, claimStatus: 'unclaimed',
  photoIds: [], updatedAt: new Date()
}, patch);

function detailEnv(doc = venueDoc(), caps) {
  const e = env(caps);
  let current = doc;
  e.setResponse((name, data) => {
    if (data.action === 'getDashboard') return { ok: true, capabilities: e.capabilities };
    if (data.action === 'claimVenue') {
      current = Object.assign({}, current, {
        claimStatus: 'claimed', claimedBy: 'o-operator', operatorOpenid: 'o-operator', claimedAt: new Date()
      });
      return { ok: true, venue: current };
    }
    return { ok: true, venue: current, courts: [], slots: [] };
  });
  return e;
}

test('venue detail shows claim button only for active venue operators on paid active unclaimed venues', async () => {
  const e = detailEnv();
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v-claim' });
  await settle();
  assert.equal(page.venue.claimStatusText, '待认领');
  assert.equal(page.canClaim, true);

  config.onClaimVenue.call(page);
  await settle();
  const claim = e.calls.find(c => c.data && c.data.action === 'claimVenue');
  assert.deepEqual(claim.data.data, { venueId: 'v-claim' });
  assert.equal(page.canClaim, false);
  assert.equal(page.venue.claimStatusText, '已认领');
});

test('venue detail hides claim button for players, free venues and claimed venues', async () => {
  const cases = [
    [venueDoc(), { isOperator: false, isVenueOperator: false, venueIds: [] }],
    [venueDoc({ isPaid: false }), { isOperator: false, isVenueOperator: true, venueIds: [] }],
    [venueDoc({ claimStatus: 'claimed', claimedBy: 'o-other' }), { isOperator: false, isVenueOperator: true, venueIds: [] }],
    [venueDoc({ status: 'disabled' }), { isOperator: false, isVenueOperator: true, venueIds: [] }]
  ];
  for (const [doc, caps] of cases) {
    const e = detailEnv(doc, caps);
    const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
    const page = instance(config);
    config.onLoad.call(page, { id: 'v-claim' });
    await settle();
    assert.equal(page.canClaim, false);
    assert.equal(e.calls.some(c => c.data && c.data.action === 'claimVenue'), false);
  }
});

test('venue detail surfaces friendly claim conflict error', async () => {
  const e = detailEnv();
  e.setResponse((name, data) => {
    if (data.action === 'getDashboard') return { ok: true, capabilities: e.capabilities };
    if (data.action === 'claimVenue') return { ok: false, error: 'VENUE_NOT_CLAIMABLE' };
    return { ok: true, venue: venueDoc(), courts: [], slots: [] };
  });
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v-claim' });
  await settle();
  config.onClaimVenue.call(page);
  await settle();
  assert.equal(e.toasts[e.toasts.length - 1].title, '该场馆不可认领');
});

test('operator venue manage reaches venue edit and player booking page', async () => {
  const e = env();
  e.setResponse((name, data) => {
    if (data.action === 'listVenues') return { ok: true, venues: [{ _id: 'v-claim', name: '收费球馆' }] };
    if (data.action === 'listVenueCourts') return { ok: true, venue: venueDoc(), courts: [] };
    return { ok: true };
  });
  const config = loadPage('../miniprogram/pages/operator/venue-manage/venue-manage.js');
  const page = instance(config);
  config.onLoad.call(page, {});
  await settle();

  config.onEditVenue.call(page);
  assert.deepEqual(e.navs[0], { url: '/pages/admin/venue-edit/venue-edit?id=v-claim' });
  config.onOpenBooking.call(page);
  assert.deepEqual(e.navs[1], { url: '/pages/venue-detail/venue-detail?id=v-claim' });
});

test('templates render claim status only in venue detail and wire claim/manage actions', () => {
  const read = rel => fs.readFileSync(require.resolve(rel), 'utf8');
  const detail = read('../miniprogram/pages/venue-detail/venue-detail.wxml');
  const manage = read('../miniprogram/pages/operator/venue-manage/venue-manage.wxml');
  const explore = read('../miniprogram/pages/venue-explore/venue-explore.wxml');
  assert.match(detail, /venue\.claimStatusText/);
  assert.match(detail, /wx:if="\{\{canClaim\}\}"[\s\S]*bindtap="onClaimVenue"[\s\S]*认领场馆/);
  assert.match(manage, /bindtap="onEditVenue"/);
  assert.match(manage, /bindtap="onOpenBooking"/);
  assert.equal(/claimStatus|待认领|已认领/.test(explore), false);
});
