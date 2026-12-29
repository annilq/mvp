import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const app = require('../miniprogram/cloudfunctions/api/operator-application.js');

const NOW = new Date('2026-12-29T12:00:00Z');
const FIELDS = {
  contactName: '张三',
  contactPhone: '13800138000',
  contactWechat: 'zhangshan',
  venueIntent: '希望运营南城篮球馆'
};

function throwsCode(fn, code) {
  assert.throws(fn, err => err.message === code, `expected ${code}`);
}

test('applyVenueOperator validates contact fields', () => {
  assert.deepEqual(app.normalizeOperatorApplication(FIELDS), FIELDS);
  throwsCode(() => app.normalizeOperatorApplication(Object.assign({}, FIELDS, { contactName: '' })), 'BAD_CONTACT');
  throwsCode(() => app.normalizeOperatorApplication(Object.assign({}, FIELDS, { contactPhone: '', contactWechat: '' })), 'BAD_CONTACT');
  throwsCode(() => app.normalizeOperatorApplication(Object.assign({}, FIELDS, { contactPhone: '123' })), 'BAD_PHONE');
  throwsCode(() => app.normalizeOperatorApplication(Object.assign({}, FIELDS, { contactWechat: 'w'.repeat(41) })), 'BAD_WECHAT_ID');
});

test('a first application creates a pending role with empty venueIds', () => {
  const decision = app.applyDecision(null, FIELDS, NOW);
  assert.equal(decision.create, true);
  assert.equal(decision.doc.status, 'pending');
  assert.equal(decision.doc.role, 'venue_operator');
  assert.deepEqual(decision.doc.venueIds, []);
  assert.equal(decision.doc.contactName, '张三');
  assert.equal(decision.doc.venueIntent, '希望运营南城篮球馆');
  assert.equal(decision.doc.createdAt, NOW);
});

test('pending and active applicants cannot reapply', () => {
  for (const status of ['pending', 'active']) {
    throwsCode(() => app.applyDecision({ _id: 'role-1', role: 'venue_operator', status }, FIELDS, NOW), 'ALREADY_APPLIED');
  }
});

test('a disabled applicant reapplies on the original roles record', () => {
  const existing = {
    _id: 'role-1', openid: 'openid-a', role: 'venue_operator', status: 'disabled',
    venueIds: ['v1'], reviewReason: '资料不完整', contactName: '旧名字'
  };
  const decision = app.applyDecision(existing, FIELDS, NOW);
  assert.equal(decision.create, false);
  assert.equal(decision.id, 'role-1');
  assert.equal(decision.set.status, 'pending');
  assert.equal(decision.set.contactName, '张三');
  assert.equal('venueIds' in decision.set, false);
  assert.deepEqual(decision.remove, ['reviewReason']);
});

test('approval preserves existing venueIds on a reused record and clears reviewReason', () => {
  const role = { _id: 'role-1', status: 'pending', role: 'venue_operator', venueIds: ['v1'], reviewReason: '旧原因' };
  const decision = app.approveDecision(role, NOW, 'admin-openid');
  assert.equal(decision.set.status, 'active');
  assert.deepEqual(decision.set.venueIds, ['v1']);
  assert.deepEqual(app.approveDecision({ _id: 'role-2', status: 'pending', role: 'venue_operator' }, NOW, 'admin-openid').set.venueIds, []);
  assert.equal(decision.set.grantedBy, 'admin-openid');
  assert.deepEqual(decision.remove, ['reviewReason']);
  throwsCode(() => app.approveDecision(null, NOW, 'admin-openid'), 'ROLE_NOT_FOUND');
  throwsCode(() => app.approveDecision(Object.assign({}, role, { status: 'active' }), NOW, 'admin-openid'), 'ROLE_NOT_PENDING');
});

test('operator application module and callers use the renamed alias', () => {
  const src = fs.readFileSync(require.resolve('../miniprogram/cloudfunctions/api/operator-application.js'), 'utf8');
  assert.equal(src.includes('normalizeApplication'), false);
  for (const name of ['index.js', 'venues.js', 'reservations.js']) {
    const caller = fs.readFileSync(require.resolve('../miniprogram/cloudfunctions/api/' + name), 'utf8');
    assert.match(caller, /const operatorApp = require\('\.\/operator-application'\);/);
    assert.equal(caller.includes("const app = require('./operator-application')"), false);
  }
});

test('rejection requires a reason and stores reviewReason on disabled', () => {
  const pending = { _id: 'role-1', status: 'pending', role: 'venue_operator' };
  throwsCode(() => app.disableDecision(pending, '', NOW, 'admin-openid'), 'REJECT_REASON_REQUIRED');
  const rejected = app.disableDecision(pending, '联系不上申请人', NOW, 'admin-openid');
  assert.equal(rejected.set.status, 'disabled');
  assert.equal(rejected.set.reviewReason, '联系不上申请人');
  const active = { _id: 'role-2', status: 'active', role: 'venue_operator', venueIds: ['v1'] };
  const disabled = app.disableDecision(active, '', NOW, 'admin-openid');
  assert.equal(disabled.set.status, 'disabled');
  assert.equal(disabled.set.reviewReason, '');
  throwsCode(() => app.disableDecision(pending, 'x'.repeat(301), NOW, 'admin-openid'), 'REJECT_REASON_REQUIRED');
});

test('granting venue access appends unique venueIds to an active operator', () => {
  const role = { _id: 'role-1', status: 'active', role: 'venue_operator', venueIds: ['v1'] };
  const decision = app.grantDecision(role, ['v2', 'v1', 'v3'], NOW);
  assert.deepEqual(decision.set.venueIds, ['v1', 'v2', 'v3']);
  throwsCode(() => app.grantDecision(Object.assign({}, role, { status: 'disabled' }), ['v2'], NOW), 'ROLE_NOT_FOUND');
  throwsCode(() => app.grantDecision(role, [], NOW), 'BAD_VENUE_IDS');
  throwsCode(() => app.grantDecision(role, [123], NOW), 'BAD_VENUE_IDS');
});

test('patch adapter clears removed fields with the database remove command', () => {
  const data = app.toUpdateData({ set: { status: 'active' }, remove: ['reviewReason'] }, () => '__REMOVED__');
  assert.deepEqual(data, { status: 'active', reviewReason: '__REMOVED__' });
});

test('admin log entries cap detail length', () => {
  const entry = app.logEntry('admin', 'approveVenueOperator', 'role', 'role-1', 'x'.repeat(500), NOW);
  assert.equal(entry.detail.length, 300);
  assert.equal(entry.actorOpenid, 'admin');
  assert.equal(entry.createdAt, NOW);
});

test('client maps operator application errors to friendly messages', async () => {
  const api = require('../miniprogram/utils/api.js');
  let errorToken = '';
  globalThis.wx = {
    cloud: { callFunction: () => Promise.resolve({ result: { ok: false, error: errorToken } }) }
  };
  errorToken = 'ALREADY_APPLIED';
  await assert.rejects(api.call('applyVenueOperator', {}), /已提交入驻申请或已是场地运营者/);
  errorToken = 'NOT_OPERATOR';
  await assert.rejects(api.call('listVenueApplications', {}), /只有运营人员可以执行此操作/);
  errorToken = 'REJECT_REASON_REQUIRED';
  await assert.rejects(api.call('disableVenueOperator', {}), /请填写拒绝原因/);
  delete globalThis.wx;
});
