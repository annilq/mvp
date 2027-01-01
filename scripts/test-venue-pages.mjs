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
  const tempRequests = [];
  const stops = [];
  const previews = [];
  const locations = [];
  const phoneCalls = [];
  const clips = [];
  const navs = [];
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
        tempRequests.push(fileList.slice());
        return Promise.resolve({
          fileList: fileList.map(id => ({ fileID: id, tempFileURL: 'https://tmp.example/' + id.split('/').pop() }))
        });
      }
    },
    stopPullDownRefresh() { stops.push(true); },
    previewImage(opts) { previews.push(opts); },
    openLocation(opts) { locations.push(opts); },
    makePhoneCall(opts) { phoneCalls.push(opts); },
    setClipboardData(opts) { clips.push(opts); if (opts.success) opts.success(); },
    showToast() {},
    navigateTo(opts) { navs.push(opts); }
  };
  const app = { globalData: { openid } };
  global.getApp = () => app;
  return {
    calls, tempRequests, stops, previews, locations, phoneCalls, clips, navs,
    setResponse(fn) { respond = fn; },
    setOpenid(v) { app.globalData.openid = v; }
  };
}

async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

const photo = tag => `cloud://avatars.7768/avatars/venues/o-1-${tag}.jpg`;
const layout = tag => `cloud://avatars.7768/avatars/venue-layout/o-1-${tag}.jpg`;

const venueDoc = tag => ({
  _id: 'v-' + tag,
  name: '南城篮球馆',
  status: 'active',
  isPaid: true,
  claimStatus: 'unclaimed',
  photoIds: [photo(tag)],
  layoutPhotoId: layout(tag),
  operatorContact: '张三',
  contactPhone: '13800138000',
  contactWechat: 'zs-ball',
  location: { address: '南城区体育路 1 号', name: '南城体育馆', latitude: 23.02, longitude: 113.75 },
  openRules: [{ weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' }],
  notices: '请穿运动鞋',
  bookingNote: '提前电话确认',
  parkingNote: '门口有停车位',
  entranceNote: '从南门进入',
  priceHint: '80 元/小时'
});

test('venue detail does not request data when unauthenticated and recovers via login', async () => {
  const e = env(null);
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v-auth', date: '2026-12-29' });
  assert.equal(e.calls.length, 0);
  assert.equal(page.authRequired, true);
  assert.match(page.error, /登录/);
  assert.equal(page.loading, false);

  config.onPullDownRefresh.call(page);
  assert.equal(e.stops.length, 1);
  assert.equal(e.calls.length, 0);

  e.setResponse(() => ({ ok: true, venue: venueDoc('auth'), courts: [], slots: [] }));
  await config.login.call(page);
  await settle();
  assert.equal(e.calls[0].name, 'api');
  assert.equal(e.calls[0].data.action, 'login');
  const detailCalls = e.calls.filter(c => c.data && c.data.action === 'getVenueDetail');
  assert.equal(detailCalls.length, 1);
  assert.deepEqual(detailCalls[0].data.data, { venueId: 'v-auth', date: '2026-12-29' });
  assert.equal(page.error, '');
  assert.equal(page.venue.name, '南城篮球馆');
  assert.equal(page.venue.claimStatusText, '待认领');
});

test('venue detail resolves cloud photo IDs in one batch and wires navigation and contact actions', async () => {
  const e = env();
  e.setResponse(() => ({ ok: true, venue: venueDoc('detail'), courts: [], slots: [] }));
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v-detail', date: '2026-12-29' });
  await settle();

  assert.equal(e.tempRequests.length, 1);
  assert.deepEqual(e.tempRequests[0], [photo('detail'), layout('detail')]);
  assert.deepEqual(page.venue.photoUrls, ['https://tmp.example/o-1-detail.jpg']);
  assert.equal(page.venue.layoutPhotoUrl, 'https://tmp.example/o-1-detail.jpg');
  assert.equal(page.venue.openRulesText, '周一至周五 08:00-22:00');
  assert.equal(page.venue.notices, '请穿运动鞋');
  assert.equal(page.venue.bookingNote, '提前电话确认');
  assert.equal(page.venue.parkingNote, '门口有停车位');
  assert.equal(page.venue.entranceNote, '从南门进入');

  // 长文本合并为页签：只保留有内容的分类，默认打开第一项
  assert.deepEqual(page.infoTabs.map(t => t.key), ['notices', 'entrance', 'booking', 'parking']);
  assert.equal(page.infoTab, 'notices');
  config.onInfoTab.call(page, { currentTarget: { dataset: { tab: 'entrance' } } });
  assert.equal(page.infoTab, 'entrance');
  config.onInfoTab.call(page, { currentTarget: { dataset: { tab: 'description' } } });
  assert.equal(page.infoTab, 'entrance', '没有内容的分类不接受切换');

  config.onPreviewImage.call(page, { currentTarget: { dataset: { urls: page.venue.photoUrls, current: page.venue.photoUrls[0] } } });
  assert.deepEqual(e.previews[0], { urls: page.venue.photoUrls, current: page.venue.photoUrls[0] });
  config.onPreviewLayout.call(page);
  assert.deepEqual(e.previews[1], { urls: [page.venue.layoutPhotoUrl], current: page.venue.layoutPhotoUrl });

  config.onOpenLocation.call(page);
  assert.equal(e.locations[0].latitude, 23.02);
  assert.equal(e.locations[0].longitude, 113.75);
  assert.equal(e.locations[0].address, '南城区体育路 1 号');
  assert.equal(e.locations[0].name, '南城体育馆');

  config.onCallPhone.call(page);
  assert.equal(e.phoneCalls[0].phoneNumber, '13800138000');
  config.onCopyWechat.call(page);
  assert.equal(e.clips[0].data, 'zs-ball');
});

test('venue detail keeps error visible on failure and stops pull-down refresh on both paths', async () => {
  const e = env();
  e.setResponse(() => ({ ok: false, error: 'VENUE_NOT_FOUND' }));
  const config = loadPage('../miniprogram/pages/venue-detail/venue-detail.js');
  const page = instance(config);
  config.onLoad.call(page, { id: 'v-missing', date: '2026-12-29' });
  await settle();
  assert.equal(page.error, '场馆不存在或已下线');
  assert.equal(page.venue, null);

  config.onPullDownRefresh.call(page);
  await settle();
  assert.equal(e.stops.length, 1);
  assert.equal(page.error, '场馆不存在或已下线');

  e.setResponse(() => ({ ok: true, venue: venueDoc('retry'), courts: [], slots: [] }));
  config.onPullDownRefresh.call(page);
  await settle();
  assert.equal(e.stops.length, 2);
  assert.equal(page.error, '');
  assert.equal(page.venue.name, '南城篮球馆');
});
