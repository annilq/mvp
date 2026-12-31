import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const store = {
  players: [
    { _id: 'p1', openid: 'user-1', nickName: '球员一' },
    { _id: 'p2', openid: 'user-2', nickName: '球员二' }
  ],
  sessions: [
    { _id: 's1', signed: ['p1'], teams: {}, captains: {}, createdAt: new Date('2025-01-01T00:00:00Z') },
    { _id: 's2', signed: ['p2'], createdAt: new Date('2026-01-01T00:00:00Z') }
  ],
  matches: [
    { _id: 'm1', sessionId: 's1', ended: true, winner: 'A', endedAt: new Date('2025-04-02T00:00:00Z'),
      parts: { p1: { team: 'A', points: 7, fouls: 1, active: true } } },
    { _id: 'm2', sessionId: 's2', ended: true, winner: 'B', endedAt: new Date('2026-04-03T00:00:00Z'),
      parts: { p2: { team: 'B', points: 12, fouls: 0, active: true } } },
    { _id: 'm3', sessionId: 's1', ended: true, winner: 'B', endedAt: new Date('2026-04-04T00:00:00Z'),
      parts: { p1: { team: 'A', points: 9, fouls: 0, active: true } } }
  ],
  roles: [], ratings: [], tags: [], announcements: [], feedbacks: [], admin_logs: [],
  venues: [], courts: [], venue_slots: [], venue_reservations: []
};
const metrics = { collectionsCreated: 0, matchReads: 0 };
const commands = {
  exists: value => ({ op: 'exists', value }),
  gte: value => ({ op: 'gte', value }),
  in: value => ({ op: 'in', value }),
  remove: () => ({ op: 'remove' })
};

function atPath(doc, path) {
  return path.split('.').reduce((value, key) => value == null ? undefined : value[key], doc);
}

function matches(doc, where) {
  return Object.keys(where).every(path => {
    const actual = atPath(doc, path);
    const expected = where[path];
    if (expected && expected.op === 'exists') return (actual !== undefined) === expected.value;
    if (expected && expected.op === 'gte') return actual >= expected.value;
    if (expected && expected.op === 'in') return expected.value.includes(actual);
    if (Array.isArray(actual)) return actual.includes(expected);
    return actual === expected;
  });
}

function collection(name) {
  const chainState = { where: {}, limit: 1000, order: null, projection: null };
  const chain = {
    where(where) { chainState.where = where; return chain; },
    orderBy(field, direction) { chainState.order = [field, direction]; return chain; },
    limit(value) { chainState.limit = value; return chain; },
    field(projection) { chainState.projection = projection; return chain; },
    async get() {
      if (name === 'matches') metrics.matchReads += 1;
      let rows = (store[name] || []).filter(row => matches(row, chainState.where));
      if (chainState.order) {
        const [field, direction] = chainState.order;
        rows = rows.slice().sort((a, b) => {
          const d = a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0;
          return direction === 'desc' ? -d : d;
        });
      }
      rows = rows.slice(0, chainState.limit).map(row => {
        if (!chainState.projection) return Object.assign({}, row);
        const projected = {};
        Object.keys(chainState.projection).forEach(key => {
          if (chainState.projection[key]) projected[key] = row[key];
        });
        return projected;
      });
      return { data: rows };
    },
    async add({ data }) {
      const row = Object.assign({ _id: name + '-' + (store[name].length + 1) }, data);
      store[name].push(row);
      return { _id: row._id };
    },
    doc(id) {
      return {
        async get() { return { data: (store[name] || []).find(row => row._id === id) || null }; },
        async update({ data }) {
          const row = (store[name] || []).find(item => item._id === id);
          if (row) Object.assign(row, data);
          return { stats: { updated: row ? 1 : 0 } };
        }
      };
    }
  };
  return chain;
}

const db = {
  command: commands,
  collection,
  async createCollection() { metrics.collectionsCreated += 1; }
};
const context = { OPENID: 'user-1' };
const cloudStub = {
  init() {},
  DYNAMIC_CURRENT_ENV: 'test',
  database() { return db; },
  getWXContext() { return { OPENID: context.OPENID }; }
};
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'wx-server-sdk') return cloudStub;
  return originalLoad.apply(this, arguments);
};
const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');
const main = require(apiPath).main;
Module._load = originalLoad;

function invoke(action, data = {}) {
  return main({ action, data });
}

test('login is idempotent and dashboard reads only this player’s matches once', async () => {
  const first = await invoke('login');
  const second = await invoke('login');
  assert.equal(first.player._id, second.player._id);
  assert.equal(metrics.collectionsCreated, 0, 'login skips unrelated collection setup');

  const monthly = await invoke('getDashboard', { period: 'month', year: 2026, month: 4 });
  assert.equal(monthly.ok, true, monthly.error);
  assert.equal(monthly.stats.matches, 1);
  assert.equal(monthly.stats.points, 9);
  assert.deepEqual(monthly.years, Array.from(new Set([new Date().getFullYear(), 2026, 2025])).sort((a, b) => b - a));
  assert.equal(monthly.statsTruncated, false);
  assert.equal(metrics.matchReads, 1, 'one participant-filtered read replaces two global reads');
  assert.equal(metrics.collectionsCreated, 12);
});
