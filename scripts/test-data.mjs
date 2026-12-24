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
const QA_TAG = JSON.parse(fs.readFileSync(new URL('./qa-seed/qa-tag.json', import.meta.url), 'utf8')).qaTag;
const LEGACY_QA_TAGS = ['mvpis-qa-local'];
const QA_TAGS = [QA_TAG, ...LEGACY_QA_TAGS.filter(t => t !== QA_TAG)];
const isQaTag = v => QA_TAGS.indexOf(v) !== -1;

function deleteBy(col, query) {
  return writeDoc(col, 'delete', query, null, null).detail;
}

if (cmd === 'reset') {
  if (!process.argv.includes('--qa-only')) {
    throw new Error('reset requires --qa-only: refuses to delete records without a QA tag');
  }
  const players = readDocs('players');
  const sessions = readDocs('sessions');
  const qaPlayers = players.filter(p => isQaTag(p.qaTag) || (p.openid || '').indexOf('qa_local_') === 0);
  const qaSessions = sessions.filter(s => isQaTag(s.qaTag) || (s._id || '').indexOf('seed_') === 0);
  const qaIds = qaPlayers.map(p => p._id);

  console.log('matches by session: ' + qaSessions.map(s => deleteBy('matches', { sessionId: s._id })).join(', '));
  for (const tag of QA_TAGS) {
    for (const col of ['matches', 'ratings', 'tags', 'sessions', 'players']) {
      console.log(col + ' ' + tag + ': ' + deleteBy(col, { qaTag: tag }));
    }
  }
  if (qaIds.length) {
    console.log('ratings by player: ' + deleteBy('ratings', { fromPlayerId: { $in: qaIds } }) + ' / ' + deleteBy('ratings', { toPlayerId: { $in: qaIds } }));
    console.log('tags by player: ' + deleteBy('tags', { toPlayerId: { $in: qaIds } }));
  }
  for (const s of qaSessions) {
    if (!isQaTag(s.qaTag)) console.log('legacy session ' + s._id + ': ' + deleteBy('sessions', { _id: s._id }));
  }
  for (const p of qaPlayers) {
    if (!isQaTag(p.qaTag)) console.log('legacy player ' + p._id + ': ' + deleteBy('players', { _id: p._id }));
  }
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
  const me = readDocs('players').find(p => p.openid.indexOf('qa_local_') !== 0 && !isQaTag(p.qaTag));
  if (!me) throw new Error('NO_REAL_PLAYER_FOUND');
  const teams = {};
  const captains = {};
  players.forEach((p, i) => {
    const t = Math.floor(i / teamSize);
    const key = String.fromCharCode(65 + t);
    if (!teams[key]) teams[key] = [];
    teams[key].push(p._id);
    captains[key] = null;
  });
  const matchIds = [];
  const teamKeys = Object.keys(teams);
  if (teamKeys.length >= 2) {
    const a = teamKeys[0], b = teamKeys[1];
    const parts = {};
    teams[a].concat(teams[b]).forEach(id => {
      parts[id] = { playerId: id, team: teams[a].indexOf(id) >= 0 ? a : b, points: 0, fouls: 0, active: true };
    });
    const matchId = 'seed_match_' + now;
    writeDoc('matches', 'insert', null, null, [{
      _id: matchId, sessionId, a, b, parts, winner: null, ended: false,
      createdAt: { $date: now }, qaTag: QA_TAG
    }]);
    matchIds.push(matchId);
  }
  const session = {
    _id: sessionId, creatorOpenid: me.openid, assignMode: 'self', teamSize: 4,
    teams, captains, signed: [me._id].concat(players.map(p => p._id)),
    matchIds, createdAt: { $date: now }, qaTag: QA_TAG
  };
  writeDoc('sessions', 'insert', null, null, [session]);
  if (players.length) {
    writeDoc('ratings', 'insert', null, null, [{
      fromPlayerId: players[0]._id, toPlayerId: me._id, score: 5,
      updatedAt: { $date: now }, qaTag: QA_TAG
    }]);
    writeDoc('tags', 'insert', null, null, [{
      toPlayerId: me._id, text: '测试标签', voters: [players[0]._id],
      createdBy: players[0]._id, createdAt: { $date: now }, qaTag: QA_TAG
    }]);
  }
  console.log('seeded sessionId=' + sessionId + ' players=' + players.length + ' matches=' + matchIds.length + ' tag=' + QA_TAG);
} else {
  console.log('usage: node scripts/test-data.mjs seed [teamCount] | reset --qa-only');
  process.exit(1);
}
