import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { commandStub } from './command-fixture.mjs';

const require = createRequire(import.meta.url);
const RESET = { __remove: true };
const store = {};
const context = { OPENID: 'player-a' };
let seq = 0;
const calls = [];

function matches(doc, where) {
  return Object.keys(where).every(k => {
    const expected = where[k];
    if (expected && typeof expected === 'object' && !expected.__in && expected.__gte === undefined
      && expected.__exists === undefined) {
      return JSON.stringify(expected) === JSON.stringify(doc[k]);
    }
    const actual = k.split('.').reduce((value, key) => value == null ? undefined : value[key], doc);
    if (expected && expected.__in) return expected.__in.indexOf(actual) >= 0;
    if (expected && expected.__gte !== undefined) return actual >= expected.__gte;
    if (expected && expected.__exists !== undefined) return (actual !== undefined) === expected.__exists;
    if (Array.isArray(actual) && expected !== undefined) return actual.indexOf(expected) >= 0;
    return actual === expected;
  });
}

function applyUpdate(doc, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v && v.__remove) delete doc[k];
    else if (v && v.__push !== undefined) {
      if (!Array.isArray(doc[k])) doc[k] = [];
      doc[k].push(v.__push);
    } else doc[k] = v;
  }
}

function collection(name) {
  function scope(where, limit) {
    const rows = () => (store[name] = store[name] || []);
    return {
      where(w) { return scope(Object.assign({}, where, w), limit); },
      orderBy() { return this; },
      limit(n) { return scope(where, n); },
      get() {
        const found = rows().filter(r => matches(r, where)).slice(0, limit);
        return Promise.resolve({ data: found.map(r => Object.assign({}, r)) });
      },
      remove() {
        const snapshot = rows().slice();
        const matched = snapshot.filter(r => matches(r, where));
        const kept = snapshot.filter(r => !matched.includes(r));
        store[name] = kept;
        const stats = { removed: matched.length };
        return new Promise(resolve => setImmediate(() => resolve({ stats })));
      },
      add({ data }) {
        const doc = Object.assign({ _id: 'id-' + (++seq) }, data);
        (store[name] = store[name] || []).push(doc);
        return Promise.resolve({ _id: doc._id });
      },
      doc(id) {
      return {
        get() {
          const found = (store[name] || []).find(r => r._id === id);
          return Promise.resolve({ data: found ? Object.assign({}, found) : null });
        },
        update({ data }) {
          const found = (store[name] || []).find(r => r._id === id);
          if (found) applyUpdate(found, data);
          return new Promise(resolve => setImmediate(() => resolve({ stats: { updated: found ? 1 : 0 } })));
        },
        remove() {
          const rows = store[name] || [];
          const before = rows.length;
          store[name] = rows.filter(r => r._id !== id);
          return Promise.resolve({ stats: { removed: before - store[name].length } });
        }
      };
      }
    };
  }
  return scope({}, 1000);
}

const serverStub = {
  init() {},
  DYNAMIC_CURRENT_ENV: 'env',
  getWXContext() { return Object.assign({}, context); },
  database() {
    return {
      command: commandStub({
        remove: () => RESET,
        in: list => ({ __in: list })
      }),
      createCollection(name) { store[name] = store[name] || []; return Promise.resolve(); },
      collection
    };
  }
};

const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'wx-server-sdk') return serverStub;
  return originalLoad.apply(this, arguments);
};
const meta = require('../miniprogram/cloudfunctions/api/session-meta.js');
const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
require(apiPath);
Module._load = originalLoad;
const main = require(apiPath).main;

function cloudCall(action, data, openid) {
  context.OPENID = openid || 'player-a';
  return main({ action, data: data || {} });
}

function pageInstance(config) {
  return Object.assign({}, config, {
    data: JSON.parse(JSON.stringify(config.data)),
    setData(patch, cb) {
      for (const [k, v] of Object.entries(patch)) {
        if (k.includes('.')) {
          const [a, b] = k.split('.');
          this.data[a] = Object.assign({}, this.data[a], { [b]: v });
        } else this.data[k] = v;
      }
      if (cb) cb();
    }
  });
}

globalThis.wx = {
  cloud: {
    callFunction({ name, data }) {
      calls.push({ name, data });
      return cloudCall(data.action, data.data, context.OPENID).then(result => ({ result }));
    }
  },
  showLoading() {}, hideLoading() {}, showToast() {}, stopPullDownRefresh() {},
  showModal(opts) { calls.push({ showModal: opts.title }); if (opts.success) opts.success({ confirm: true }); },
  navigateTo(args) { calls.push({ navigateTo: args }); },
  navigateBack(args) { this.lastBack = { args }; calls.push({ navigateBack: args }); },
  switchTab(args) { calls.push({ switchTab: args }); },
  openLocation(args) { calls.push({ openLocation: args }); },
  createAnimation() { return { translateY() { return this; }, opacity() { return this; }, step() { return this; }, export() { return {}; } }; }
};
globalThis.getApp = () => ({ globalData: { openid: 'player-a', playerId: 'p1' } });
let indexConfig, sessionConfig;
globalThis.Page = config => {
  if (config.onOpenCreate) indexConfig = config;
  else if (config.onSaveDetails) sessionConfig = config;
};
require('../miniprogram/utils/api.js');
require('../miniprogram/pages/index/index.js');
require('../miniprogram/pages/session/session.js');
delete globalThis.Page;

const ACTIVE_VENUE = {
  _id: 'v-active', status: 'active', name: '南城篮球馆',
  location: { address: '南城区体育路 1 号', latitude: 23.02, longitude: 113.75 },
  entranceNote: '从南门进入，从左到右依次为 1、2、3、4 号场',
  operatorContact: '张三', contactPhone: '13800138000', contactWechat: 'zs-ball',
  pendingUpdate: { entranceNote: '未审核的新说明' }
};
const DISABLED_VENUE = { _id: 'v-off', status: 'disabled', name: '已下架球馆' };

function seed() {
  for (const k of Object.keys(store)) delete store[k];
  calls.length = 0;
  seq = 0;
  store.players = [{ _id: 'p1', openid: 'player-a', nickName: '张三' }];
  store.venues = [Object.assign({}, ACTIVE_VENUE, { location: Object.assign({}, ACTIVE_VENUE.location) }),
    Object.assign({}, DISABLED_VENUE)];
}

test('venue patch derives location and clears venueId on manual input', () => {
  assert.deepEqual(meta.buildVenuePatch({ venueId: 'v-active', location: '手动地点' }, {}, ACTIVE_VENUE),
    { venueId: 'v-active', location: '南城篮球馆' });
  assert.deepEqual(meta.buildVenuePatch({ venueId: 'v-active' }, {},
    { _id: 'v-active', status: 'active', name: '篮'.repeat(45) }),
    { venueId: 'v-active', location: '篮'.repeat(40) });
  assert.throws(() => meta.buildVenuePatch({ venueId: 'v-off' }, {}, DISABLED_VENUE), /^Error: VENUE_NOT_FOUND$/);
  assert.deepEqual(meta.buildVenuePatch({ venueId: '' }, { venueId: 'v-active' }, null), { venueId: RESET });
  assert.deepEqual(meta.buildVenuePatch({ location: '手动地点' }, { venueId: 'v-active' }, null), { venueId: RESET });
  assert.deepEqual(meta.buildDetailsPatch({ venueId: 'v-active', location: '手动地点' }, {}), {});
  assert.deepEqual(meta.sessionDetailsView({ time: '2026-12-30 19:00', location: '南城篮球馆', venueId: 'v-active' }),
    { time: '2026-12-30 19:00', location: '南城篮球馆', venueId: 'v-active' });
  assert.deepEqual(meta.sessionDetailsView({ time: '', location: '旧球场' }),
    { time: '', location: '旧球场', venueId: '' });
});

test('createSession and updateSessionDetails enforce active venue and mutual exclusion', async () => {
  seed();
  const created = await cloudCall('createSession', { venueId: 'v-active', location: '不应写入', time: '2026-12-30 19:00' });
  assert.equal(created.ok, true, created.error);
  assert.equal(created.session.venueId, 'v-active');
  assert.equal(created.session.location, '南城篮球馆');
  assert.equal(created.venue.name, '南城篮球馆');
  assert.equal(created.venue.entranceNote, '从南门进入，从左到右依次为 1、2、3、4 号场');
  assert.equal(created.venue.location.address, '南城区体育路 1 号');
  assert.equal('pendingUpdate' in created.venue, false);
  assert.equal((store.venue_slots || []).length, 0);

  const disabled = await cloudCall('createSession', { venueId: 'v-off' });
  assert.equal(disabled.error, 'VENUE_NOT_FOUND');
  const missing = await cloudCall('createSession', { venueId: 'v-missing' });
  assert.equal(missing.error, 'VENUE_NOT_FOUND');

  const manual = await cloudCall('createSession', { location: '手动球场' });
  assert.equal(manual.ok, true, manual.error);
  assert.equal(manual.session.location, '手动球场');
  assert.equal('venueId' in manual.session, false);
  assert.equal(manual.venue, null);

  const switchedToManual = await cloudCall('updateSessionDetails',
    { sessionId: created.session._id, location: '改手填地点' });
  assert.equal(switchedToManual.ok, true, switchedToManual.error);
  assert.equal(switchedToManual.session.location, '改手填地点');
  assert.equal('venueId' in switchedToManual.session, false);
  assert.equal('venueId' in store.sessions.find(s => s._id === created.session._id), false);

  const switchedToVenue = await cloudCall('updateSessionDetails',
    { sessionId: switchedToManual.session._id, venueId: 'v-active', location: '忽略的地点' });
  assert.equal(switchedToVenue.ok, true, switchedToVenue.error);
  assert.equal(switchedToVenue.session.venueId, 'v-active');
  assert.equal(switchedToVenue.session.location, '南城篮球馆');

  const badSwitch = await cloudCall('updateSessionDetails',
    { sessionId: switchedToVenue.session._id, venueId: 'v-off' });
  assert.equal(badSwitch.error, 'VENUE_NOT_FOUND');
  assert.equal(store.sessions.find(s => s._id === switchedToVenue.session._id).location, '南城篮球馆');

  const longVenue = { _id: 'v-long', status: 'active', name: '篮'.repeat(45) };
  store.venues.push(longVenue);
  const capped = await cloudCall('createSession', { venueId: 'v-long' });
  assert.equal(capped.ok, true, capped.error);
  assert.equal(Array.from(capped.session.location).length, 40);

  store.venues.find(v => v._id === 'v-active').status = 'disabled';
  const offline = await cloudCall('getSession', { sessionId: switchedToVenue.session._id });
  assert.equal(offline.venue, null);
  assert.equal(offline.session.location, '南城篮球馆');
});

test('session dashboard, list and summary projections carry venueId without changing history', async () => {
  seed();
  const created = await cloudCall('createSession', { venueId: 'v-active' });
  store.sessions.push({ _id: 'legacy', creatorOpenid: 'player-a', assignMode: 'captain', teamSize: 4,
    teams: {}, captains: {}, signed: ['p1'], matchIds: [], location: '旧球场' });
  store.matches = store.matches || [];
  store.matches.push({ _id: 'm1', sessionId: created.session._id, a: 'A', b: 'B', winner: 'A',
    ended: true, parts: { p1: { team: 'A', points: 10, pts1: 10, pts2: 0, pts3: 0, fouls: 0 } } });
  store.sessions.find(s => s._id === created.session._id).matchIds = ['m1'];

  const dash = await cloudCall('getDashboard', {});
  const dashVenue = dash.sessions.find(s => s._id === created.session._id);
  const dashLegacy = dash.sessions.find(s => s._id === 'legacy');
  assert.equal(dashVenue.venueId, 'v-active');
  assert.equal(dashVenue.location, '南城篮球馆');
  assert.equal(dashLegacy.venueId, '');
  assert.equal(dashLegacy.location, '旧球场');

  const list = await cloudCall('listMySessions', {});
  assert.equal(list.sessions.find(s => s._id === created.session._id).venueId, 'v-active');
  assert.equal(list.sessions.find(s => s._id === 'legacy').venueId, '');

  const summary = await cloudCall('getSessionSummary', { sessionId: created.session._id });
  assert.equal(summary.ok, true, summary.error);
  assert.equal(summary.summary.venueId, 'v-active');
});

test('client maps VENUE_NOT_FOUND to friendly message', async () => {
  const api = require('../miniprogram/utils/api.js');
  const orig = wx.cloud.callFunction;
  wx.cloud.callFunction = () => Promise.resolve({ result: { ok: false, error: 'VENUE_NOT_FOUND' } });
  await assert.rejects(() => api.call('createSession', { venueId: 'v-off' }), /场馆不存在或已下线/);
  wx.cloud.callFunction = orig;
});

test('create-session modal sends venueId or manual location exclusively', async () => {
  seed();
  calls.length = 0;
  const p = pageInstance(indexConfig);
  await p.onOpenCreate();
  assert.deepEqual(p.data.venues.map(v => v._id), ['v-active']);
  assert.equal(p.data.assignMode, 'self');
  assert.equal(p.data.venueMode, 'venue');
  assert.equal(p.data.venueId, 'v-active');
  assert.equal(p.data.venueName, '南城篮球馆');
  assert.deepEqual(p.data.assignModeOptions.map(option => option.label), ['自选队伍', '队长选人']);

  p.onVenueMode({ currentTarget: { dataset: { mode: 'venue' } } });
  p.onVenuePick({ detail: { value: 0 } });
  p.onLocation({ detail: { value: '残留手动地点' } });
  await p.onCreate();
  const venueCall = calls.find(c => c.data && c.data.action === 'createSession');
  assert.equal(venueCall.data.data.venueId, 'v-active');
  assert.equal('location' in venueCall.data.data, false);

  calls.length = 0;
  p.onVenueMode({ currentTarget: { dataset: { mode: 'manual' } } });
  p.onLocation({ detail: { value: '手动输入球场' } });
  await p.onCreate();
  const manualCall = calls.find(c => c.data && c.data.action === 'createSession');
  assert.equal(manualCall.data.data.location, '手动输入球场');
  assert.equal('venueId' in manualCall.data.data, false);
});

test('session detail renders venue card, navigation and switching before creating teams', async () => {
  seed();
  const created = await cloudCall('createSession', { venueId: 'v-active' });
  calls.length = 0;
  const s = pageInstance(sessionConfig);
  s.data.sessionId = created.session._id;
  await s.ensureMe();
  await s.refresh();
  assert.equal(s.data.error, '');
  assert.equal(s.data.venueCard.name, '南城篮球馆');
  assert.equal(s.data.venueCard.address, '南城区体育路 1 号');
  assert.equal(s.data.venueCard.entranceNote, '从南门进入，从左到右依次为 1、2、3、4 号场');
  assert.equal(s.data.venueCard.contactPhone, '13800138000');
  assert.equal(s.data.venueCard.canNavigate, true);

  s.onNavigateVenue();
  const nav = calls.find(c => c.openLocation);
  assert.equal(nav.openLocation.latitude, 23.02);
  assert.equal(nav.openLocation.address, '南城区体育路 1 号');
  s.onOpenVenueDetail();
  assert.equal(calls.find(c => c.navigateTo).navigateTo.url, '/pages/venue-detail/venue-detail?venueId=v-active');

  await s.onOpenEdit();
  assert.equal(s.data.metaDraft.venueMode, 'venue');
  assert.equal(s.data.metaDraft.venueId, 'v-active');

  calls.length = 0;
  s.onEditVenueMode({ currentTarget: { dataset: { mode: 'manual' } } });
  s.onEditLocation({ detail: { value: '改手填地点' } });
  await s.onSaveDetails();
  const editManual = calls.find(c => c.data && c.data.action === 'updateSessionDetails');
  assert.equal(editManual.data.data.venueId, '');
  assert.equal(editManual.data.data.location, '改手填地点');
  assert.equal('venueId' in store.sessions.find(x => x._id === created.session._id), false);

  calls.length = 0;
  await Promise.resolve();
  s.onOpenEdit();
  s.onEditVenueMode({ currentTarget: { dataset: { mode: 'venue' } } });
  s.onEditVenuePick({ detail: { value: 0 } });
  await s.onSaveDetails();
  const editVenue = calls.find(c => c.data && c.data.action === 'updateSessionDetails');
  assert.equal(editVenue.data.data.venueId, 'v-active');
  assert.equal('location' in editVenue.data.data, false);
  assert.equal(store.sessions.find(x => x._id === created.session._id).location, '南城篮球馆');
});

test('an empty session can be deleted only by its creator, even with other signups', async () => {
  seed();
  store.players=store.players.concat([{ _id: 'p2', openid: 'player-b', nickName: '李四' }]);
      const created = await cloudCall('createSession', { assignMode: 'self' });
  const id = created.session._id;
  assert.equal(created.session.assignMode, 'self');
  store.sessions.find(x => x._id === id).signed.push('p3');
  store.players=store.players.concat([{ _id: 'p3', openid: 'player-b', nickName: '李四' }]);
  const asB = await cloudCall('deleteSession', { sessionId: id }, 'player-b');
  assert.equal(asB.error, 'NOT_CREATOR', 'rejected delete: ' + JSON.stringify(asB));
  assert.ok(store.sessions.some(x => x._id === id));
  const deleted = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(deleted.ok, true, deleted.error);
  assert.equal(store.sessions.find(x => x._id === id), undefined);
});

test('deleteSession rejects sessions with a match, an unregistered match, or members in a team', async () => {
  seed();
  const created = await cloudCall('createSession', { assignMode: 'self' });
  const id = created.session._id;
  const original = store.sessions.find(x => x._id === id);
  store.sessions = [Object.assign({}, original, { matchIds: ['m-deleted'] })];
  const history = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(history.error, 'SESSION_HAS_MATCHES');
  assert.equal(store.sessions.length, 1);
  store.matches = [{ _id: 'm-legacy', sessionId: id }];
  store.sessions = [Object.assign({}, original, { matchIds: [] })];
  const orphan = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(orphan.error, 'SESSION_HAS_MATCHES');
  assert.equal(store.sessions.length, 1);
  store.matches = [];
  store.sessions = [Object.assign({}, original, { teams: { A: ['player-b'] } })];
  const occupied = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(occupied.error, 'SESSION_HAS_MATCHES');
  assert.equal(store.sessions.length, 1);
  store.sessions = [Object.assign({}, original, { teams: { A: ['player-b'] } })];
  const changed = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(changed.error, 'SESSION_HAS_MATCHES');
  assert.equal(store.sessions.length, 1);
  store.matches = [];
  store.sessions = [Object.assign({}, original, { teams: {} })];
  const removed = await cloudCall('deleteSession', { sessionId: id });
  assert.equal(removed.ok, true, JSON.stringify(removed));
  assert.equal(store.sessions.length, 0);
});

test('session page exposes delete only to the creator before any team or match', async () => {
  seed();
  const created = await cloudCall('createSession', { assignMode: 'self' });
  const id = created.session._id;
  calls.length = 0;
  const page = pageInstance(sessionConfig);
  page.data.sessionId = id;
  page.data.me = 'p1';
  await page.refresh();
  assert.equal(page.data.canDelete, true);
  page.onOpenDelete();
  assert.equal(page.data.deleteOpen, true);
  page.onCloseDelete();
  assert.equal(page.data.deleteOpen, false);
  page.onOpenDelete();
  const first = page.onConfirmDelete();
  assert.equal(page.data.deleting, true);
  assert.equal(page.onConfirmDelete(), undefined);
  await first;
  assert.equal(calls.filter(c => c.data && c.data.action === 'deleteSession').length, 1);
  assert.equal(store.sessions.some(s => s._id === id), false);
  assert.ok(globalThis.wx.lastBack, JSON.stringify(calls.map(c => c.name ? c.name + ':' + c.data.action : Object.keys(c)[0])));
  assert.equal(page.data.deleting, false);
  assert.equal(page.data.deleteOpen, false);
});

test('session page keeps delete disabled for members, teams, and matches', async () => {
  seed();
  const id = 's-visibility';
  store.sessions = [{ _id: id, creatorOpenid: 'player-a', assignMode: 'self', teamSize: 4, teams: {}, captains: {}, signed: ['p1'], matchIds: [] }];
  store.players.push({ _id: 'p3', openid: 'player-b', nickName: '李四' });
  const member = pageInstance(sessionConfig);
  member.data.sessionId = id;
  member.data.session = null;
  member.data.me = 'p3';
  member.data.playerMap = {};
  assert.equal(member.data.deleting, false);
  globalThis.getApp = () => ({ globalData: { openid: 'guest', playerId: 'p3' } });
  assert.equal(member.data.gone, false);
  await member.refresh();
  assert.equal(member.data.isCreator, false);
  assert.equal(member.data.canDelete, false);
  globalThis.getApp = () => ({ globalData: { openid: 'player-a', playerId: 'p1' } });
  function ownerView() {
    const page = pageInstance(sessionConfig);
    page.renderSession({ session: store.sessions[0], matches: [], playerMap: { p1: { nickName: '张三', avatarUrl: '' } } }, store.sessions[0], { p1: { nickName: '张三', avatarUrl: '' } }, 'p1');
    return page;
  }
  const owner = ownerView();
  assert.equal(owner.data.canDelete, true);
  store.sessions[0].creatorOpenid = 'player-b';
  const previousCreator = ownerView().data.canDelete;
  assert.equal(previousCreator, false);
  store.sessions[0].creatorOpenid = 'player-a';
  assert.equal(ownerView().data.canDelete, true);
  store.sessions[0].teams = { A: ['player-b'] };
  assert.equal(ownerView().data.canDelete, false);
  store.sessions[0].teams = {};
  store.matches = [{ _id: 'm-before-start', sessionId: id, ended: false }];
  store.sessions[0].matchIds = ['m-before-start'];
  assert.equal(ownerView().data.canDelete, false);
});

test('getSession stays read-only; joinSession adds pending signup in both modes and leaveSession removes it', async () => {
  seed();
  store.players.push({ _id: 'p2', openid: 'player-b', nickName: '李四' });
  const captain = await cloudCall('createSession', { assignMode: 'captain' });
  const cid = captain.session._id;
  const peek = await cloudCall('getSession', { sessionId: cid }, 'player-b');
  assert.equal(peek.ok, true, peek.error);
  assert.deepEqual(store.sessions.find(s => s._id === cid).signed, ['p1'], 'reading a session does not join it');

  const joined = await cloudCall('joinSession', { sessionId: cid }, 'player-b');
  assert.equal(joined.ok, true, joined.error);
  assert.deepEqual(store.sessions.find(s => s._id === cid).signed, ['p1', 'p2']);
  await cloudCall('joinSession', { sessionId: cid }, 'player-b');
  assert.deepEqual(store.sessions.find(s => s._id === cid).signed, ['p1', 'p2'], 'joining twice does not duplicate');

  const left = await cloudCall('leaveSession', { sessionId: cid }, 'player-b');
  assert.equal(left.ok, true, left.error);
  assert.deepEqual(store.sessions.find(s => s._id === cid).signed, ['p1']);

  const self = await cloudCall('createSession', { assignMode: 'self' });
  const sid = self.session._id;
  const selfJoin = await cloudCall('joinSession', { sessionId: sid }, 'player-b');
  assert.equal(selfJoin.ok, true, selfJoin.error);
  const selfSession = store.sessions.find(s => s._id === sid);
  assert.deepEqual(selfSession.signed, ['p1', 'p2']);

  // 自选队伍模式下已进队的球员退出球局，同时离开队伍和报名名单。
  Object.assign(selfSession, { teams: { A: ['p1', 'p2'] } });
  const teamLeave = await cloudCall('leaveSession', { sessionId: sid }, 'player-b');
  assert.equal(teamLeave.ok, true, teamLeave.error);
  assert.deepEqual(selfSession.signed, ['p1']);
  assert.deepEqual(selfSession.teams.A, ['p1']);

  // 队长退出时清掉队长身份，队伍其他成员保留。
  Object.assign(selfSession, { signed: ['p1', 'p2'], teams: { A: ['p1', 'p2'], B: ['p3'] }, captains: { A: 'p2', B: 'p3' } });
  const captainLeave = await cloudCall('leaveSession', { sessionId: sid }, 'player-b');
  assert.equal(captainLeave.ok, true, captainLeave.error);
  assert.deepEqual(selfSession.signed, ['p1']);
  assert.deepEqual(selfSession.teams.A, ['p1']);
  assert.deepEqual(selfSession.captains, { B: 'p3' });

  const creatorLeave = await cloudCall('leaveSession', { sessionId: sid }, 'player-a');
  assert.equal(creatorLeave.error, 'CREATOR_CANNOT_LEAVE');
  assert.deepEqual(selfSession.signed, ['p1']);
});

test('session page auto-joins on open once, and leaving is not undone by later polling', async () => {
  seed();
  store.players.push({ _id: 'p2', openid: 'player-b', nickName: '李四' });
  const created = await cloudCall('createSession', { assignMode: 'captain' });
  const id = created.session._id;
  globalThis.getApp = () => ({ globalData: { openid: '', playerId: '' } });
  context.OPENID = 'player-b';
  try {
    const page = pageInstance(sessionConfig);
    await page.onLoad({ id });
    assert.equal(page.data.me, 'p2');
    assert.deepEqual(store.sessions.find(s => s._id === id).signed, ['p1', 'p2']);
    assert.equal(page.data.notSignedView.length, 0, 'auto-joined viewer sees no manual join banner');
    assert.equal(page.data.canLeaveSession, true);

    page.onLeaveSession();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(store.sessions.find(s => s._id === id).signed, ['p1'], 'confirmed leave removes signup');
    assert.equal(calls.filter(c => c.showModal).length, 1);

    const session = { _id: id, creatorOpenid: 'player-a', assignMode: 'captain', teamSize: 4, teams: {}, captains: {}, signed: ['p1'], matchIds: [] };
    store.sessions = [session];
    page.data.gone = false;
    page.data.error = '';
    await page.refresh();
    assert.deepEqual(store.sessions.find(s => s._id === id).signed, ['p1'], 'polling after leaving does not re-join');
    assert.equal(page.data.notSignedView.length, 1, 'left player can join again manually');
    assert.equal(page.data.canLeaveSession, false);
  } finally {
    context.OPENID = 'player-a';
    globalThis.getApp = () => ({ globalData: { openid: 'player-a', playerId: 'p1' } });
  }
});
