import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const auth = require('../miniprogram/cloudfunctions/api/auth.js');
const ADMIN = auth.SUPER_ADMIN_OPENIDS[0];

const store = { players: [], sessions: [], roles: [] };
const reads = { players: 0, sessions: 0 };

function makeStore(name, apiMode = false) {
  const state = { limit: 1000, order: null, where: null, field: null, snapshot: null };
  const observation = obs[name];
  const handle = {
    orderBy(field, direction) {
      state.order = [field, direction];
      // 游标只在超过一页时生效；一页以内保持原始排序。
      state.snapshot = null;
      return handle;
    },
    limit(n) { state.limit = n; state.snapshot = null; return handle; },
    field(fields) {
      state.field = Object.fromEntries(Object.keys(fields).map(key => [key, fields[key]]));
      state.snapshot = null;
      return handle;
    },
    prepare() {
      const limit = state.limit || 1000;
      const [field, direction] = state.order || ['_id', 'asc'];
      let rows = store[name].slice().sort((a, b) => (direction === 'desc' ? -1 : 1)
        * (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0));
      if (state.where && state.where['_id'] && state.where['_id'].gt !== undefined) {
        rows = rows.filter(row => row._id > state.where['_id'].gt);
      }
      if (state.field) {
        rows = rows.map(row => Object.fromEntries(Object.keys(state.field).filter(key => state.field[key])
          .map(key => [key, row[key]])));
      }
      return rows.slice(0, limit);
    },
    async get() {
      if (!apiMode) return { data: store[name].slice() };
      if (state.swap) { state.swap = false; return { data: [] }; }
      const rows = handle.prepare();
      reads[name] += 1;
      if (observation.partial === 1) {
        observation.partial = 2;
        throw new Error('network lost on second page');
      }
      return { data: rows, __count: store[name].length };
    },
    where(query) {
      state.where = {};
      for (const key of Object.keys(query)) {
        const value = query[key];
        if (key === '_id' && value && value.$gt !== undefined) state.where[key] = { gt: value.$gt };
        else state.where[key] = value;
      }
      state.snapshot = null;
      return handle;
    },
    async update() { throw new Error('unexpected collection write'); },
    async add({ data }) { throw new Error('unexpected collection write'); }
  };
  return handle;
}

const names = ['players', 'sessions', 'roles', 'admin_logs', 'matches', 'ratings', 'tags',
  'feedbacks', 'announcements', 'venues', 'courts', 'venue_slots', 'venue_reservations'];
// Use the product's actual query contract rather than treating cached chain snapshots as rows.
const obs = Object.fromEntries(names.map(name => [name, { partial: 0 }]));
const makeDatabase = () => ({
  command: { gt: value => ({ $gt: value }) },
  collection(col) { return makeStore(col, true); },
  createCollection() { return Promise.resolve(); }
});
function loadWith(cloud, path) {
  const original = Module._load;
  Module._load = function (name) { return name === 'wx-server-sdk' ? cloud : original.apply(this, arguments); };
  try {
    for (const id of Object.keys(require.cache)) {
      const dir = require('node:path').dirname(path);
      if (id.startsWith(dir + '/') && id !== path && !id.includes('/node_modules/')) delete require.cache[id];
    }
    delete require.cache[path];
    return require(path);
  } finally {
    Module._load = original;
  }
}
const databaseStub = makeDatabase();
let listRegistrations;
let currentOpenid = 'player-2';
const invokedCloud = {
  init() {},
  DYNAMIC_CURRENT_ENV: 'test',
  getWXContext() { return { OPENID: currentOpenid }; },
  database() { return databaseStub; }
};
const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
loadWith(invokedCloud, apiPath);
// 确保测试不会意外连上真实云数据库。
assert.equal(invokedCloud.database(), databaseStub, 'isolated database fixture is active');
const registrations = require('../miniprogram/cloudfunctions/api/registrations.js');
const main = event => {
  const data = event && event.data || {};
  return registrations.listRegistrationsFor(currentOpenid, {
    players: databaseStub.collection('players'),
    sessions: databaseStub.collection('sessions'),
    db: databaseStub
  })(data).then(result => Object.assign({ ok: true }, result), error => ({ ok: false, error: error.message }));
};
function list(data) {
  currentOpenid = ADMIN;
  return main({ action: 'listRegistrations', data: data || {} });
}

test.beforeEach(() => {
  for (const entries of Object.values(store)) entries.splice(0, entries.length);
  reads.players = 0;
  reads.sessions = 0;
  for (const name of names) obs[name].partial = 0;
  store.players.splice(0, store.players.length,
    { _id: 'p1', openid: 'a', nickName: '', avatarUrl: '', createdAt: new Date('2027-01-01T03:00:00Z'), secret: 'excluded' },
    { _id: 'p2', openid: 'b', nickName: ' 小A ', avatarUrl: 'cloud://avatar', createdAt: new Date('2027-01-02T02:00:00Z') },
    { _id: 'p3', openid: 'c', nickName: '小B', createdAt: new Date('2027-01-01T04:00:00Z') });
  store.sessions.splice(0, store.sessions.length,
    { _id: 's1', signed: ['p1'], createdAt: new Date('2027-01-02T03:00:00Z'), secret: 'excluded' },
    // p1 加入多个球局，p3 还没打比赛，但在报名名单里。
    { _id: 's2', signed: ['p3', 'p1'], createdAt: new Date('2027-01-02T04:00:00Z') },
    { _id: 's3', signed: ['p3'], createdAt: new Date('2027-01-02T05:00:00Z') });
});

test('API derives membership from complete roster pages, includes participants without matches and keeps newest registrations', async () => {
  const result = await list({ limit: 1, openid: 'forged', playerId: 'p2' });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.registeredCount, 3);
  assert.equal(result.joinedCount, 2);
  assert.equal(result.players.length, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.partial, false);
  assert.equal(result.players[0]._id, 'p2', 'registration time, not id or nickname, is primary');
  assert.equal(result.players[0].nickName, '小A');
  assert.equal(result.players[0].joined, false, 'cannot infer membership from unrelated sessions or another player');
  assert.equal('openid' in result.players[0], false);
  assert.equal('secret' in result.players[0], false);
  assert.equal('openid' in result, false);

  const all = await list();
  assert.deepEqual(all.players.map(p => [p._id, p.joined]), [['p2', false], ['p3', true], ['p1', true]]);
  assert.equal(all.players.find(p => p._id === 'p3').latestJoinedAt, '2027-01-02T05:00:00.000Z');
  assert.equal(all.players.find(p => p._id === 'p1').latestJoinedAt, '2027-01-02T04:00:00.000Z');
  assert.equal(all.players[0].latestJoinedAt, '');
});

test('empty datasets mean zero registrations and zero joined, rather than a failure', async () => {
  store.players.splice(0, store.players.length);
  store.sessions.splice(0, store.sessions.length);
  const result = await list();
  assert.equal(result.ok, true);
  assert.deepEqual(result.players, []);
  assert.equal(result.registeredCount, 0);
  assert.equal(result.joinedCount, 0);
  assert.equal(result.partial, false);
});

test('operator endpoint rejects unauthorized callers before querying roster collections', async () => {
  for (const openid of [undefined, '', 'player-1']) {
    currentOpenid = openid;
    const result = await main({ action: 'listRegistrations' });
    assert.equal(result.error, 'NOT_OPERATOR');
    assert.equal('players' in result, false);
    assert.equal('registeredCount' in result, false);
  }
  assert.equal(reads.sessions, 0);
  assert.equal(reads.players, 0);
});

test('a failed roster page does not turn the known subset into unjoined players', async () => {
  store.sessions.splice(0, store.sessions.length, { _id: 's1', signed: ['p1'], createdAt: new Date('2027-01-02T03:00:00Z') });
  obs.sessions.partial = 1;
  const result = await list();
  assert.equal(result.ok, true);
  assert.equal(result.partial, true);
  assert.equal(result.joinedCount, null);
  assert.equal(result.players.every(p => p.joined === false && p.latestJoinedAt === ''), true);
});

test('pagination visits subsequent pages without dropping results, and surfaces incomplete scans', async () => {
  store.players.splice(0, store.players.length, ...Array.from({ length: 1001 }, (_, i) => ({ _id: 'p' + String(i).padStart(4, '0'), createdAt: new Date('2027-01-01T00:00:00Z') })));
  store.sessions.splice(0, store.sessions.length, ...store.players.map(p => ({ _id: 's' + p._id, signed: [p._id], createdAt: '2027-01-01T00:00:00Z' })));
  obs.players.partial = 1;
  const partial = await list();
  assert.equal(partial.partial, true);
  assert.equal(partial.playersTruncated, true);
  assert.equal(partial.joinedCount, null);
  assert.equal(reads.players, 1, 'first-page failure stops without fetching more pages');
  assert.equal(reads.sessions, 2, 'session pagination still proceeds independently');
  const ok = await list();
  assert.equal(ok.partial, false);
  assert.equal(ok.registeredCount, 1001);
  assert.equal(ok.joinedCount, 1001);
  assert.equal(ok.players.length, 50);
  assert.equal(ok.truncated, true);
});

test('missing signed arrays, malformed counts and unrecognized names do not fabricate a joined status', async () => {
  store.sessions.push({ _id: 'bad-roster', createdAt: '2027-01-01T00:00:00Z' });
  const result = await list();
  assert.equal(result.partial, true);
  assert.equal(result.sessionsWithoutIds, true);
  assert.equal(result.joinedCount, null);
});
function queryOf(rows, fail = false, noCount = false) {
  const q = { orderBy() { return q; }, skip() { return q; }, limit() { return q; }, async get() {
    if (fail) throw new Error('query failed');
    return { data: rows.map(r => (noCount ? r : Object.assign({ _id: 0 }, r))) };
  } };
  return q;
}

test('the admin entry is routed to the new page, which fetches restricted data and handles late responses and errors', async () => {
  const app = JSON.parse(fs.readFileSync(require.resolve('../miniprogram/app.json'), 'utf8'));
  assert.ok(app.pages.includes('pages/admin/registrations/registrations'));
  const home = fs.readFileSync(require.resolve('../miniprogram/pages/admin/home/home.wxml'), 'utf8');
  assert.match(home, /bindtap="onOpenRegistrations"[^>]*aria-label="查看注册球员"/);
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/admin/registrations/registrations.wxml'), 'utf8');
  const renderedTags = [...wxml.matchAll(/<([a-z-]+)([^>]+)>/g)];
  assert.equal(renderedTags.every(m => !/wx:if=/.test(m[2]) || new Set(m[2].match(/wx:if=/g)).size === 1), true, 'no duplicated wx:if');
  assert.match(wxml, /wx:if="\{\{!visiblePlayers.length && !listError\}\}"/);
  assert.match(wxml, /wx:elif="\{\{!listError\}\}"/);
  assert.match(wxml, /wx:if="\{\{!partial\}\}"[^>]*>/);
  assert.match(wxml, /wx:else class="status">状态未知/);

  let PageConfig;
  const priorPage = globalThis.Page;
  let number = 'one';
  const calls = [];
  function deferred() {
    const d = {};
    d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
    return d;
  }
  const replies = {};
  globalThis.Page = val => { PageConfig = val; };
  globalThis.wx = {};
  const apiPath = require.resolve('../miniprogram/utils/api.js');
  const originalCache = require.cache[apiPath];
  const pagePath = require.resolve('../miniprogram/pages/admin/registrations/registrations.js');
  const originalPageCache = require.cache[pagePath];
  try {
    require.cache[apiPath] = { id: apiPath, filename: apiPath,
      exports: { call: (action, data) => {
        calls.push({ action, data });
        replies[number] = deferred();
        return replies[number].promise;
      }, resolveAvatars: urls => Promise.resolve({}) } };
    delete require.cache[pagePath];
    require(pagePath);
  } finally {
    globalThis.Page = priorPage;
    delete globalThis.wx;
    if (originalCache) require.cache[apiPath] = originalCache; else delete require.cache[apiPath];
    if (originalPageCache) require.cache[pagePath] = originalPageCache; else delete require.cache[pagePath];
  }
  const p = Object.assign(Object.create(PageConfig), { data: JSON.parse(JSON.stringify(PageConfig.data)),
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); } });

  number = 'old';
  const oldLoad = p.load();
  number = 'current';
  const latestLoad = p.load();
  assert.deepEqual(calls[0], { action: 'listRegistrations', data: { limit: 1000 } });
  replies.current.resolve({ players: [{ _id: 'p1', createdAt: '2027-01-01T00:00:00Z', avatarUrl: 'cloud://avatar' }], registeredCount: 1, joinedCount: 0 });
  await latestLoad;
  assert.equal(p.data.loaded, true);
  assert.equal(p.data.partial, false);
  assert.equal(p.data.visiblePlayers[0].name, '微信用户');
  assert.equal(p.data.visiblePlayers[0].initial, '球');
  assert.equal(p.data.unjoinedCount, 1);
  p.onFilter({ currentTarget: { dataset: { filter: 'unjoined' } } });
  assert.equal(p.data.visiblePlayers.length, 1);
  p.onFilter({ currentTarget: { dataset: { filter: 'joined' } } });
  assert.equal(p.data.visiblePlayers.length, 0);
  replies.old.resolve({ players: [{ _id: 'old' }], registeredCount: 100, joinedCount: 100 });
  await oldLoad;
  assert.equal(p.data.registeredCount, 1, 'stale requests do not replace the latest response');
  number = 'failure';
  const failedLoad = p.load();
  replies.failure.reject(new Error('权限变化或网络中断'));
  await failedLoad;
  assert.equal(p.data.error, '权限变化或网络中断');
  assert.equal(p.data.loading, false);
  assert.equal(p.data.registeredCount, 1);
  number = 'recovered';
  const retryLoad = p.load();
  replies.recovered.resolve({ players: [], registeredCount: 0, joinedCount: 0 });
  await retryLoad;
  assert.equal(p.data.error, '', 'retry clears the error');
  assert.equal(p.data.visiblePlayers.length, 0);
  assert.equal(p.data.totalCount, 0);
  assert.equal(p.data.loading, false);
  number = 'incomplete';
  const partialLoad = p.load();
  replies.incomplete.resolve({ players: [{ _id: 'p1', joined: false, createdAt: 'bad' }], partial: true,
    registeredCount: 1, joinedCount: null });
  await partialLoad;
  assert.equal(p.data.partial, true);
  assert.equal(p.data.joinedCount, null);
  assert.equal(p.data.unjoinedCount, null);
  p.onFilter({ currentTarget: { dataset: { filter: 'unjoined' } } });
  assert.equal(p.data.visiblePlayers.length, 0, 'unjoined filter must not label unknown status as unjoined');
  assert.equal(p.data.visiblePlayers.length, 0);
  p.onFilter({ currentTarget: { dataset: { filter: 'all' } } });
  assert.equal(p.data.visiblePlayers[0].createdText, '记录时间缺失');
});
