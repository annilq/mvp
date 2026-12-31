import { commandStub, matchWhere } from './command-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const apiPath = require.resolve('../miniprogram/cloudfunctions/api/index.js');

const RESET = { __remove: true };
const store = {};
const context = { OPENID: 'player-a' };
let seq = 0;

function matches(doc, where) {
  return matchWhere(doc, where);
}

function applyUpdate(doc, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v && v.__remove) delete doc[k];
    else doc[k] = v;
  }
}

function collection(name) {
  const rows = () => (store[name] = store[name] || []);
  const query = { where: {}, limit: 1000 };
  const chain = {
    where(w) { query.where = Object.assign({}, query.where, w); return chain; },
    orderBy() { return chain; },
    limit(n) { query.limit = n; return chain; },
    get() {
      const found = rows().filter(r => matches(r, query.where)).slice(0, query.limit);
      return Promise.resolve({ data: found.map(r => Object.assign({}, r)) });
    },
    add({ data }) {
      const doc = Object.assign({ _id: 'id-' + (++seq) }, data);
      rows().push(doc);
      return Promise.resolve({ _id: doc._id });
    },
    doc(id) {
      return {
        get() {
          const found = rows().find(r => r._id === id);
          return Promise.resolve({ data: found ? Object.assign({}, found) : null });
        },
        update({ data }) {
          const found = rows().find(r => r._id === id);
          if (found) applyUpdate(found, data);
          return Promise.resolve({ stats: { updated: found ? 1 : 0 } });
        }
      };
    }
  };
  return chain;
}

const stub = {
  init() {},
  DYNAMIC_CURRENT_ENV: 'env',
  getWXContext() { return Object.assign({}, context); },
  database() {
    return {
      command: commandStub({ remove: () => RESET }),
      createCollection(name) { store[name] = store[name] || []; return Promise.resolve(); },
      collection
    };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return stub;
  return originalLoad.apply(this, arguments);
};
require(apiPath);
Module._load = originalLoad;

const main = require(apiPath).main;

function call(action, data, openid) {
  context.OPENID = openid;
  return main({ action, data: data || {} });
}

test('operator application lifecycle through the api dispatcher', async () => {
  for (const k of Object.keys(store)) delete store[k];
  seq = 0;
  store.players = [{ _id: 'p1', openid: 'player-a', nickName: '张三' }];
  const admin = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
  const apply = {
    contactName: '张三', contactPhone: '13800138000', contactWechat: 'zs', venueIntent: '南城球馆'
  };

  const applied = await call('applyVenueOperator', apply, 'player-a');
  assert.equal(applied.ok, true, applied.error);
  assert.equal(applied.applicationId, 'id-1');
  const created = store.roles[0];
  assert.equal(created.openid, 'player-a');
  assert.equal(created.status, 'pending');
  assert.deepEqual(created.venueIds, []);

  const duplicate = await call('applyVenueOperator', apply, 'player-a');
  assert.equal(duplicate.error, 'ALREADY_APPLIED');

  const forbidden = await call('listVenueApplications', {}, 'player-a');
  assert.equal(forbidden.error, 'NOT_OPERATOR');

  const rejected = await call('disableVenueOperator', { openid: 'player-a', reviewReason: '资料待补充' }, admin);
  assert.equal(rejected.ok, true, rejected.error);
  assert.equal(rejected.role.status, 'disabled');
  assert.equal(rejected.role.reviewReason, '资料待补充');
  assert.equal(store.admin_logs.length, 1);
  assert.equal(store.admin_logs[0].action, 'disableVenueOperator');

  const reapplied = await call('applyVenueOperator', apply, 'player-a');
  assert.equal(reapplied.ok, true, reapplied.error);
  assert.equal(reapplied.applicationId, created._id);
  assert.equal(store.roles.length, 1);
  assert.equal(store.roles[0].status, 'pending');
  assert.equal('reviewReason' in store.roles[0], false);

  const approved = await call('approveVenueOperator', { openid: 'player-a' }, admin);
  assert.equal(approved.ok, true, approved.error);
  assert.equal(approved.role.status, 'active');
  assert.deepEqual(approved.role.venueIds, []);
  assert.equal('reviewReason' in approved.role, false);
  assert.equal(store.admin_logs.length, 2);

  const granted = await call('grantVenueAccess', { openid: 'player-a', venueIds: ['venue-1', 'venue-2'] }, admin);
  assert.equal(granted.ok, true, granted.error);
  assert.deepEqual(granted.role.venueIds, ['venue-1', 'venue-2']);
  assert.equal(store.admin_logs.length, 3);

  const listed = await call('listVenueApplications', {}, admin);
  assert.equal(listed.ok, true, listed.error);
  assert.equal(listed.applications.length, 1);
  assert.equal(listed.truncated, false);
});
