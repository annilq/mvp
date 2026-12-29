import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const view = require('../miniprogram/utils/venue-view.js');

const PHOTO = 'cloud://avatars.7768/avatars/venues/o-1-0.jpg';
const PHOTO2 = 'cloud://avatars.7768/avatars/venues/o-1-1.jpg';
const LAYOUT = 'cloud://avatars.7768/avatars/venue-layout/o-1-0.jpg';
const URLS = {
  [PHOTO]: 'https://tmp.example/photo0.jpg',
  [PHOTO2]: 'https://tmp.example/photo1.jpg',
  [LAYOUT]: 'https://tmp.example/layout.jpg'
};

const venue = () => ({
  _id: 'v1',
  name: '南城篮球馆',
  operatorContact: '张三',
  contactPhone: '13800138000',
  contactWechat: 'zs-ball',
  photoIds: [PHOTO, PHOTO2],
  layoutPhotoId: LAYOUT,
  location: { address: '南城区体育路 1 号', name: '南城体育馆', latitude: 23.02, longitude: 113.75 },
  openRules: [
    { weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' },
    { weekdays: [6, 7], start: '09:00', end: '18:00' }
  ],
  priceHint: '80 元/小时',
  description: '室内木地板',
  notices: '请穿运动鞋',
  bookingNote: '提前电话确认',
  parkingNote: '门口有停车位',
  entranceNote: '从南门进入，从左到右 1、2 号场',
  isPaid: true,
  claimStatus: 'unclaimed'
});

test('formatOpenRules renders weekday ranges and ignores malformed rules', () => {
  assert.deepEqual(view.formatOpenRules([
    { weekdays: [1, 2, 3, 4, 5], start: '08:00', end: '22:00' },
    { weekdays: [6, 7], start: '09:00', end: '18:00' }
  ]), ['周一至周五 08:00-22:00', '周六至周日 09:00-18:00']);
  assert.deepEqual(view.formatOpenRules([
    { weekdays: [1, 3, 7], start: '10:00', end: '12:00' },
    { weekdays: [2], start: 'bad', end: '12:00' },
    { weekdays: [], start: '10:00', end: '12:00' }
  ]), ['周一、周三、周日 10:00-12:00']);
  assert.deepEqual(view.formatOpenRules(undefined), []);
});

test('formatClaimStatus shows unclaimed only for paid venues', () => {
  assert.equal(view.formatClaimStatus({ isPaid: true, claimStatus: 'unclaimed' }), '待认领');
  assert.equal(view.formatClaimStatus({ isPaid: true, claimStatus: 'claimed' }), '已认领');
  assert.equal(view.formatClaimStatus({ isPaid: false, claimStatus: 'unclaimed' }), '');
  assert.equal(view.formatClaimStatus({}), '');
});

test('buildVenueCard projects active venues without claim status', () => {
  const card = view.buildVenueCard(venue(), URLS);
  assert.equal(card._id, 'v1');
  assert.equal(card.name, '南城篮球馆');
  assert.equal(card.address, '南城区体育路 1 号');
  assert.equal(card.priceHint, '80 元/小时');
  assert.equal(card.photoUrl, 'https://tmp.example/photo0.jpg');
  assert.equal(card.contactSummary, '张三 · 13800138000 · 微信 zs-ball');
  assert.equal(card.activeCourtCount, null);
  assert.equal(card.activeCourtCountText, '');
  assert.equal('claimStatusText' in card, false);

  const withCount = view.buildVenueCard(Object.assign(venue(), { activeCourtCount: 3 }), URLS);
  assert.equal(withCount.activeCourtCountText, '已启用 3 个场地');
});

test('buildVenueView resolves all photo IDs and projects detail sections', () => {
  const courts = [
    { _id: 'c1', status: 'active', code: '1' },
    { _id: 'c2', status: 'active', code: '2' },
    { _id: 'c3', status: 'disabled', code: '3' }
  ];
  const detail = view.buildVenueView(venue(), courts, URLS);
  assert.deepEqual(detail.photoUrls, ['https://tmp.example/photo0.jpg', 'https://tmp.example/photo1.jpg']);
  assert.equal(detail.layoutPhotoUrl, 'https://tmp.example/layout.jpg');
  assert.equal(detail.openRulesText, '周一至周五 08:00-22:00\n周六至周日 09:00-18:00');
  assert.equal(detail.entranceNote, '从南门进入，从左到右 1、2 号场');
  assert.equal(detail.notices, '请穿运动鞋');
  assert.equal(detail.bookingNote, '提前电话确认');
  assert.equal(detail.parkingNote, '门口有停车位');
  assert.equal(detail.operatorContact, '张三');
  assert.equal(detail.contactPhone, '13800138000');
  assert.equal(detail.contactWechat, 'zs-ball');
  assert.equal(detail.claimStatusText, '待认领');
  assert.equal(detail.hasLocation, true);
  assert.equal(detail.latitude, 23.02);
  assert.equal(detail.longitude, 113.75);
  assert.equal(detail.activeCourtCountText, '已启用 2 个场地');

  const withoutCoords = view.buildVenueView({ location: { address: '体育路 1 号' }, photoIds: [PHOTO] }, [], URLS);
  assert.equal(withoutCoords.hasLocation, false);
  assert.equal(withoutCoords.layoutPhotoUrl, '');
  assert.equal(withoutCoords.claimStatusText, '');
  assert.equal(withoutCoords.activeCourtCountText, '已启用 0 个场地');
});

test('todayDate formats local calendar date', () => {
  assert.equal(view.todayDate(new Date(2026, 11, 29)), '2026-12-29');
  assert.equal(view.todayDate(new Date(2027, 0, 5)), '2027-01-05');
});
