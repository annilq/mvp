#!/usr/bin/env node
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const APPID = 'wxb34b388daa45d7b7';
const ENV = 'whoismvp-d5gv7x9b78f2ed337';
const CLIENT = 'DSH';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bball-test-'));

function wechatide(args) {
  const out = execFileSync('wechatide', ['-c', CLIENT, ...args], { encoding: 'utf8' });
  return JSON.parse(out.slice(out.indexOf('{')));
}

function writeDoc(collection, action, query, update, documents) {
  const args = ['cloud_db_write_doc', '--appid', APPID, '--env', ENV,
    '--collection-name', collection, '--action', action];
  if (query) {
    const q = path.join(tmp, 'q.json');
    fs.writeFileSync(q, JSON.stringify(query));
    args.push('--query-file', q, '--is-multi');
  }
  if (update) {
    const u = path.join(tmp, 'u.json');
    fs.writeFileSync(u, JSON.stringify(update));
    args.push('--update-file', u);
  }
  if (documents) {
    const d = path.join(tmp, 'd.json');
    fs.writeFileSync(d, JSON.stringify(documents));
    args.push('--documents-file', d);
  }
  const r = wechatide(args);
  const taskId = r.result && r.result.taskId;
  if (!taskId) throw new Error('No taskId: ' + JSON.stringify(r));
  for (let i = 0; i < 12; i++) {
    execFileSync('sleep', ['5']);
    const p = wechatide(['polling_task_result', '--task-id', taskId]);
    const status = p.result && p.result.status;
    if (status === 'success') return p.result;
    if (status === 'failed' || status === 'cancelled' || status === 'expired') {
      throw new Error('Task ' + status + ': ' + JSON.stringify(p.result));
    }
  }
  throw new Error('Task still pending after 60s, confirm in DevTools: ' + taskId);
}

function readDocs(collection) {
  const q = path.join(tmp, 'all.json');
  fs.writeFileSync(q, '{}');
  const r = wechatide(['cloud_db_read_doc', '--appid', APPID, '--env', ENV,
    '--collection-name', collection, '--query-file', q]);
  return (r.result && r.result.data) || [];
}

const cmd = process.argv[2];
const QA_TAG = 'mvpis-qa-local';
if (cmd === 'reset') {
  if (!process.argv.includes('--qa-only')) {
    throw new Error('reset requires --qa-only: refuses to delete records without a QA tag');
  }
  const qaSessions = readDocs('sessions').filter(s => s.qaTag === QA_TAG || (s._id || '').indexOf('seed_') === 0);
  for (const s of qaSessions) {
    console.log('matches of ' + s._id + ': ' + writeDoc('matches', 'delete', { sessionId: s._id }, null, null).detail);
  }
  console.log('sessions: ' + writeDoc('sessions', 'delete', { qaTag: QA_TAG }, null, null).detail);
  console.log('players: ' + writeDoc('players', 'delete', { qaTag: QA_TAG }, null, null).detail);
  console.log('qa-only reset done');
} else if (cmd === 'seed') {
  const count = Number(process.argv[3]) || 4;
  const teamSize = 4;
  const now = Date.now();
  const docs = Array.from({ length: count }, (_, i) => ({
    openid: 'qa_local_' + now + '_' + i,
    nickName: '测试' + (i + 1),
    avatarUrl: '',
    createdAt: { $date: now + i },
    qaTag: QA_TAG
  }));
  writeDoc('players', 'insert', null, null, docs);
  const players = readDocs('players').filter(p => p.openid.indexOf('qa_local_' + now + '_') === 0);
  const sessionId = 'seed_' + now;
  const me = readDocs('players').find(p => p.openid.indexOf('qa_local_') !== 0 && !p.qaTag);
  const teams = {};
  const captains = {};
  players.forEach((p, i) => {
    const t = Math.floor(i / teamSize);
    const key = String.fromCharCode(65 + t);
    if (!teams[key]) teams[key] = [];
    teams[key].push(p._id);
    captains[key] = null;
  });
  const session = {
    _id: sessionId, creatorOpenid: me.openid, assignMode: 'self', teamSize: 4,
    teams, captains, signed: [me._id].concat(players.map(p => p._id)),
    matchIds: [], createdAt: { $date: now }, qaTag: QA_TAG
  };
  writeDoc('sessions', 'insert', null, null, [session]);
  console.log('seeded sessionId=' + sessionId + ' players=' + players.length);
} else {
  console.log('usage: node scripts/test-data.mjs seed [teamCount] | reset');
  process.exit(1);
}
