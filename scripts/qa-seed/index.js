const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const { qaTag: TAG } = require('./qa-tag.json');
const LEGACY_QA_TAGS = ['mvpis-qa-local'];
const QA_TAGS = [TAG, ...LEGACY_QA_TAGS];
const isQaTag = v => QA_TAGS.indexOf(v) !== -1;
const isLegacyOpenid = v => (v || '').indexOf('qa_local_') === 0;
const isLegacySeedId = v => (v || '').indexOf('seed_') === 0;
const NAMES = [
  '阿哲', '老周', '阿明', '阿飞', '小陈', '大壮', '小林', '胖虎',
  '阿凯', '栋栋', '亮亮', '大鹏', '老钱', '小宇', '铁柱'
];

function splitPoints(points) {
  const pts3 = Math.floor(points / 3);
  const rem = points - pts3 * 3;
  const pts2 = Math.floor(rem / 2);
  return { pts1: rem - pts2 * 2, pts2, pts3 };
}

function part(playerId, team, points, fouls, active) {
  return Object.assign({ playerId, team, points, fouls, active: active !== false }, splitPoints(points));
}

function matchDoc(sessionId, a, b, parts, ended, date, stage, extra) {
  const ts = new Date(date).getTime();
  const doc = {
    sessionId, a, b, parts,
    winner: null, ended: !!ended,
    createdAt: new Date(ts),
    stage: stage || 'group',
    round: 1,
    qaTag: TAG
  };
  if (ended) {
    const sum = t => Object.keys(parts).reduce((s, id) => parts[id].team === t ? s + parts[id].points : s, 0);
    const sa = sum(a), sb = sum(b);
    if (sa === sb) throw new Error('DRAW_NOT_ALLOWED: ' + a + ' vs ' + b + ' ' + sa + ':' + sb);
    doc.winner = sa > sb ? a : b;
    doc.startedAt = new Date(ts - 3600000);
    doc.endedAt = new Date(ts);
  }
  return Object.assign(doc, extra || {});
}

const add = (col, doc) => db.collection(col).add({ data: doc }).then(r => r._id);

async function addMany(col, docs) {
  const ids = [];
  for (let i = 0; i < docs.length; i += 40) {
    const batch = await Promise.all(docs.slice(i, i + 40).map(d => add(col, d)));
    ids.push(...batch);
  }
  return ids;
}

function distribute(total, weights) {
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const w = weightSum > 0 ? weights : weights.map(() => 1);
  const denom = weightSum > 0 ? weightSum : weights.length;
  const raw = w.map(x => total * x / denom);
  const out = raw.map(Math.floor);
  const left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => ({ i, frac: x - out[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let j = 0; j < left; j++) out[order[j].i] += 1;
  return out;
}

function gcd(a, b) {
  while (b) { const t = a % b; a = b; b = t; }
  return a;
}

async function cleanup() {
  const allPlayers = (await db.collection('players').limit(1000).get()).data;
  const allSessions = (await db.collection('sessions').limit(1000).get()).data;
  const qaPlayers = allPlayers.filter(p => isQaTag(p.qaTag) || isLegacyOpenid(p.openid));
  const qaSessions = allSessions.filter(s => isQaTag(s.qaTag) || isLegacySeedId(s._id));
  const qaIds = qaPlayers.map(p => p._id);
  const qaSessionIds = qaSessions.map(s => s._id);
  const removed = { ratings: 0, tags: 0, matches: 0, sessions: 0, players: 0 };
  const del = (col, cond) => db.collection(col).where(cond).remove()
    .then(r => { removed[col] += (r.stats && r.stats.removed) || 0; });

  for (const sid of qaSessionIds) {
    await del('matches', { sessionId: sid });
  }
  for (const col of ['matches', 'ratings', 'tags', 'sessions', 'players']) {
    await del(col, { qaTag: _.in(QA_TAGS) });
  }
  if (qaIds.length) {
    await del('ratings', { fromPlayerId: _.in(qaIds) });
    await del('ratings', { toPlayerId: _.in(qaIds) });
    await del('tags', { toPlayerId: _.in(qaIds) });
  }
  for (const s of qaSessions) {
    if (!isQaTag(s.qaTag)) await del('sessions', { _id: s._id });
  }
  for (const p of qaPlayers) {
    if (!isQaTag(p.qaTag)) await del('players', { _id: p._id });
  }
  return { ok: true, action: 'cleanup', tag: TAG, removed };
}

async function seedLight(event) {
  const count = Number(event && event.teamCount) || 4;
  const teamSize = 4;
  const now = Date.now();
  const existing = (await db.collection('players').limit(1000).get()).data;
  const me = existing.find(p => !isQaTag(p.qaTag) && !isLegacyOpenid(p.openid));
  if (!me) return { ok: false, error: 'NO_REAL_PLAYER_FOUND' };
  await cleanup();

  const ids = await Promise.all(Array.from({ length: count }, (_, i) => add('players', {
    openid: 'qa_local_' + now + '_' + i,
    nickName: '测试' + (i + 1),
    avatarUrl: '',
    createdAt: new Date(now + i),
    qaTag: TAG
  })));
  const teams = {};
  const captains = {};
  ids.forEach((id, i) => {
    const key = String.fromCharCode(65 + Math.floor(i / teamSize));
    if (!teams[key]) { teams[key] = []; captains[key] = null; }
    teams[key].push(id);
  });
  const matchIds = [];
  const teamKeys = Object.keys(teams);
  if (teamKeys.length >= 2) {
    const a = teamKeys[0], b = teamKeys[1];
    const parts = {};
    teams[a].concat(teams[b]).forEach(id => {
      parts[id] = { playerId: id, team: teams[a].indexOf(id) >= 0 ? a : b, points: 0, pts1: 0, pts2: 0, pts3: 0, fouls: 0, active: true };
    });
    matchIds.push(await add('matches', {
      sessionId: 'seed_' + now, a, b, parts, winner: null, ended: false,
      createdAt: new Date(now), qaTag: TAG
    }));
  }
  const sessionId = await add('sessions', {
    creatorOpenid: me.openid, assignMode: 'self', teamSize,
    teams, captains, signed: [me._id].concat(ids),
    matchIds, createdAt: new Date(now), qaTag: TAG
  });
  if (ids.length) {
    await add('ratings', {
      fromPlayerId: ids[0], toPlayerId: me._id, score: 5,
      updatedAt: new Date(now), qaTag: TAG
    });
    await add('tags', {
      toPlayerId: me._id, text: '测试标签', voters: [ids[0]],
      createdBy: ids[0], createdAt: new Date(now), qaTag: TAG
    });
  }
  return { ok: true, action: 'seedLight', sessionId, players: ids.length, matches: matchIds.length, qaTag: TAG };
}

async function seed() {
  const existing = (await db.collection('players').limit(20).get()).data;
  const me = existing.find(p => !p.qaTag);
  if (!me) throw new Error('NO_REAL_PLAYER_FOUND');
  await cleanup();

  const meId = me._id;
  const ids = await Promise.all(NAMES.map((_, i) => add('players', {
    openid: 'qa_openid_' + (i + 1),
    nickName: NAMES[i],
    avatarUrl: '',
    createdAt: new Date('2025-08-01T10:00:00Z'),
    qaTag: TAG
  })));
  const P = {};
  ids.forEach((id, i) => { P[i + 1] = id; });

  // 1) 2026 赛季 · 自选 · 4 队单循环 · 6 场已结束（含退出留分、3分、犯规）
  const s1Promise = add('sessions', {
    creatorOpenid: me.openid, assignMode: 'self', teamSize: 4,
    teams: {}, captains: { A: null, B: null, C: null, D: null },
    signed: [], matchIds: [], format: 'round_robin',
    createdAt: new Date('2026-11-15T12:00:00Z'), qaTag: TAG
  });
  // 2) 队长选人 · 进行中 · 蛇形到 D 队
  const s2Promise = add('sessions', {
    creatorOpenid: me.openid, assignMode: 'captain', teamSize: 4,
    teams: { A: [meId, P[4]], B: [P[1], P[5]], C: [P[2], P[6]], D: [P[3], P[7]] },
    captains: { A: meId, B: P[1], C: P[2], D: P[3] },
    signed: [meId, P[1], P[2], P[3], P[4], P[5], P[6], P[7], P[8], P[9], P[10], P[11], P[12], P[13]],
    matchIds: [], createdAt: new Date('2026-12-22T12:00:00Z'), qaTag: TAG
  });
  // 3) 两半区+淘汰赛 · 已决出冠军 A
  const s3Promise = add('sessions', {
    creatorOpenid: 'qa_openid_1', assignMode: 'self', teamSize: 4,
    teams: {}, captains: { A: null, B: null, C: null, D: null },
    signed: [], matchIds: [], format: 'groups_knockout',
    groups: { G1: ['A', 'B'], G2: ['C', 'D'] },
    advanceCount: 2, knockoutRound: 2, knockoutBye: null,
    createdAt: new Date('2026-12-10T11:00:00Z'), qaTag: TAG
  });
  // 4) 已报名待分队
  const s4Promise = add('sessions', {
    creatorOpenid: me.openid, assignMode: 'self', teamSize: 4,
    teams: {}, captains: {},
    signed: [meId, P[1], P[2], P[3], P[4], P[5], P[6], P[7], P[8], P[9]],
    matchIds: [], createdAt: new Date('2026-12-23T09:00:00Z'), qaTag: TAG
  });
  // 5) 2025 上赛季历史球局
  const s5Promise = add('sessions', {
    creatorOpenid: 'qa_openid_4', assignMode: 'self', teamSize: 4,
    teams: {}, captains: { A: null, B: null },
    signed: [], matchIds: [], format: 'round_robin',
    createdAt: new Date('2025-11-20T12:00:00Z'), qaTag: TAG
  });
  // 6) 进行中比赛 · 现场记分页
  const s6Promise = add('sessions', {
    creatorOpenid: me.openid, assignMode: 'self', teamSize: 4,
    teams: {}, captains: { A: null, B: null },
    signed: [], matchIds: [], format: 'round_robin',
    createdAt: new Date('2026-12-23T14:00:00Z'), qaTag: TAG
  });

  const [s1, , s3, , s5, s6] = await Promise.all([s1Promise, s2Promise, s3Promise, s4Promise, s5Promise, s6Promise]);

  const t1 = {
    A: [meId, P[1], P[2], P[3]], B: [P[4], P[5], P[6], P[7]],
    C: [P[8], P[9], P[10], P[11]], D: [P[12], P[13], P[14], P[15]]
  };
  const t3 = {
    A: [meId, P[1], P[2], P[3]], B: [P[4], P[5], P[6], P[7]],
    C: [P[8], P[9], P[10], P[11]], D: [P[12], P[13], P[14], P[15]]
  };
  const t5 = { A: [meId, P[1], P[2], P[3]], B: [P[4], P[5], P[6], P[7]] };
  const t6 = { A: [meId, P[1], P[2], P[3]], B: [P[4], P[5], P[6], P[7]] };
  function koParts(teamMap, a, b, pa, pb) {
    const parts = {};
    teamMap[a].forEach((id, i) => { parts[id] = part(id, a, pa[i], i % 3); });
    teamMap[b].forEach((id, i) => { parts[id] = part(id, b, pb[i], i % 2); });
    return parts;
  }

  const m1 = [
    matchDoc(s1, 'A', 'B', {
      [meId]: part(meId, 'A', 8, 2), [P[1]]: part(P[1], 'A', 6, 1),
      [P[2]]: part(P[2], 'A', 2, 3), [P[3]]: part(P[3], 'A', 5, 0, false),
      [P[4]]: part(P[4], 'B', 7, 1), [P[5]]: part(P[5], 'B', 5, 2),
      [P[6]]: part(P[6], 'B', 4, 0), [P[7]]: part(P[7], 'B', 2, 1)
    }, true, '2026-11-15T13:00:00Z', 'group', { slot: 0 }),
    matchDoc(s1, 'A', 'C', {
      [meId]: part(meId, 'A', 6, 1), [P[1]]: part(P[1], 'A', 4, 2),
      [P[2]]: part(P[2], 'A', 3, 0), [P[3]]: part(P[3], 'A', 2, 1),
      [P[8]]: part(P[8], 'C', 8, 0), [P[9]]: part(P[9], 'C', 6, 2),
      [P[10]]: part(P[10], 'C', 4, 1), [P[11]]: part(P[11], 'C', 3, 1)
    }, true, '2026-11-29T13:00:00Z', 'group', { slot: 1 }),
    matchDoc(s1, 'A', 'D', {
      [meId]: part(meId, 'A', 10, 3), [P[1]]: part(P[1], 'A', 5, 1),
      [P[2]]: part(P[2], 'A', 4, 0), [P[3]]: part(P[3], 'A', 3, 2),
      [P[12]]: part(P[12], 'D', 6, 1), [P[13]]: part(P[13], 'D', 5, 2),
      [P[14]]: part(P[14], 'D', 4, 1), [P[15]]: part(P[15], 'D', 4, 0)
    }, true, '2026-12-06T13:00:00Z', 'group', { slot: 2 }),
    matchDoc(s1, 'B', 'C', {
      [P[4]]: part(P[4], 'B', 6, 1), [P[5]]: part(P[5], 'B', 5, 0),
      [P[6]]: part(P[6], 'B', 4, 2), [P[7]]: part(P[7], 'B', 4, 1),
      [P[8]]: part(P[8], 'C', 5, 1), [P[9]]: part(P[9], 'C', 4, 2),
      [P[10]]: part(P[10], 'C', 4, 0), [P[11]]: part(P[11], 'C', 4, 1)
    }, true, '2026-12-13T13:00:00Z', 'group', { slot: 3 }),
    matchDoc(s1, 'B', 'D', {
      [P[4]]: part(P[4], 'B', 7, 1), [P[5]]: part(P[5], 'B', 5, 2),
      [P[6]]: part(P[6], 'B', 4, 0), [P[7]]: part(P[7], 'B', 4, 1),
      [P[12]]: part(P[12], 'D', 5, 1), [P[13]]: part(P[13], 'D', 4, 0),
      [P[14]]: part(P[14], 'D', 3, 2), [P[15]]: part(P[15], 'D', 2, 1)
    }, true, '2026-12-19T13:00:00Z', 'group', { slot: 4 }),
    matchDoc(s1, 'C', 'D', {
      [P[8]]: part(P[8], 'C', 7, 1), [P[9]]: part(P[9], 'C', 6, 0),
      [P[10]]: part(P[10], 'C', 5, 1), [P[11]]: part(P[11], 'C', 3, 2),
      [P[12]]: part(P[12], 'D', 5, 2), [P[13]]: part(P[13], 'D', 4, 1),
      [P[14]]: part(P[14], 'D', 4, 0), [P[15]]: part(P[15], 'D', 3, 1)
    }, true, '2026-12-21T13:00:00Z', 'group', { slot: 5 })
  ];
  const m3 = [
    matchDoc(s3, 'A', 'B', koParts(t3, 'A', 'B', [8, 6, 4, 3], [7, 5, 3, 2]), true, '2026-12-10T13:00:00Z', 'group', { group: 'G1', slot: 0 }),
    matchDoc(s3, 'C', 'D', koParts(t3, 'C', 'D', [7, 6, 5, 3], [5, 4, 3, 2]), true, '2026-12-10T15:00:00Z', 'group', { group: 'G2', slot: 1 }),
    matchDoc(s3, 'A', 'D', koParts(t3, 'A', 'D', [9, 6, 4, 2], [6, 5, 4, 3]), true, '2026-12-17T13:00:00Z', 'knockout', { round: 1, slot: 0 }),
    matchDoc(s3, 'B', 'C', koParts(t3, 'B', 'C', [8, 6, 5, 2], [7, 5, 4, 2]), true, '2026-12-17T15:00:00Z', 'knockout', { round: 1, slot: 1 }),
    matchDoc(s3, 'A', 'B', koParts(t3, 'A', 'B', [10, 7, 5, 3], [8, 6, 4, 2]), true, '2026-12-23T13:00:00Z', 'knockout', { round: 2, slot: 0 })
  ];
  const m5 = matchDoc(s5, 'A', 'B', {
    [meId]: part(meId, 'A', 9, 1), [P[1]]: part(P[1], 'A', 5, 2),
    [P[2]]: part(P[2], 'A', 3, 0), [P[3]]: part(P[3], 'A', 2, 1, false),
    [P[4]]: part(P[4], 'B', 8, 1), [P[5]]: part(P[5], 'B', 6, 0),
    [P[6]]: part(P[6], 'B', 4, 2), [P[7]]: part(P[7], 'B', 3, 1)
  }, true, '2025-11-20T13:00:00Z', 'group');
  const m6 = matchDoc(s6, 'A', 'B', {
    [meId]: part(meId, 'A', 6, 1), [P[1]]: part(P[1], 'A', 4, 2),
    [P[2]]: part(P[2], 'A', 3, 0), [P[3]]: part(P[3], 'A', 3, 1, false),
    [P[4]]: part(P[4], 'B', 5, 1), [P[5]]: part(P[5], 'B', 4, 0),
    [P[6]]: part(P[6], 'B', 3, 2), [P[7]]: part(P[7], 'B', 2, 1)
  }, false, '2026-12-23T14:00:00Z', 'group');
  m6.startedAt = new Date('2026-12-23T14:05:00Z');

  const allMatchDocs = m1.concat(m3, [m5, m6]);
  const matchIds = await Promise.all(allMatchDocs.map(m => add('matches', m)));
  const m1Ids = matchIds.slice(0, m1.length);
  const m3Ids = matchIds.slice(m1.length, m1.length + m3.length);
  const m5Id = matchIds[matchIds.length - 2];
  const m6Id = matchIds[matchIds.length - 1];

  await Promise.all([
    db.collection('sessions').doc(s1).update({ data: { teams: t1, signed: [].concat(t1.A, t1.B, t1.C, t1.D), matchIds: m1Ids } }),
    db.collection('sessions').doc(s3).update({ data: { teams: t3, signed: [].concat(t3.A, t3.B, t3.C, t3.D), matchIds: m3Ids } }),
    db.collection('sessions').doc(s5).update({ data: { teams: t5, signed: [].concat(t5.A, t5.B), matchIds: [m5Id] } }),
    db.collection('sessions').doc(s6).update({ data: { teams: t6, signed: [].concat(t6.A, t6.B), matchIds: [m6Id] } })
  ]);

  const ratingPairs = [
    [P[1], meId, 4.5], [P[2], meId, 5], [P[3], meId, 3.5],
    [meId, P[1], 5], [meId, P[2], 4.5], [P[3], P[1], 4],
    [P[5], P[2], 3.5], [P[6], P[2], 2], [P[1], P[3], 4.5],
    [P[8], P[4], 3], [P[9], P[5], 2.5], [P[10], P[6], 1.5]
  ];
  const tagDefs = [
    [meId, '神射手', [P[1], P[2], P[3]]],
    [meId, '防守硬', [P[1], P[5]]],
    [meId, '靠谱队友', [P[3]]],
    [P[1], '速度怪', [meId, P[2], P[4], P[6]]],
    [P[1], '好队长', [meId, P[3]]],
    [P[2], '篮板王', [P[1], P[5], P[8]]],
    [P[2], '爱摸鱼', [P[6]]],
    [P[3], '三分准', [meId, P[9]]],
    [P[4], '全场最拼的男人', [P[8]]]
  ];
  await Promise.all([
    ...ratingPairs.map(([from, to, score]) => add('ratings', {
      fromPlayerId: from, toPlayerId: to, score,
      updatedAt: new Date('2026-12-22T10:00:00Z'), qaTag: TAG
    })),
    ...tagDefs.map(([to, text, voters]) => add('tags', {
      toPlayerId: to, text, voters,
      createdBy: voters[0], createdAt: new Date('2026-12-20T10:00:00Z'), qaTag: TAG
    }))
  ]);

  return {
    ok: true, action: 'seed', tag: TAG,
    counts: {
      players: NAMES.length, sessions: 6, matches: allMatchDocs.length,
      ratings: ratingPairs.length, tags: tagDefs.length
    },
    meId, meName: me.nickName,
    ids: { s1, s3, s5, s6, m6: m6Id }
  };
}

async function seedRanking() {
  await cleanup();
  const allPlayers = (await db.collection('players').limit(1000).get()).data;
  const realPlayers = allPlayers.filter(p => !isQaTag(p.qaTag) && !isLegacyOpenid(p.openid));
  if (!realPlayers.length) return { ok: false, error: 'NO_REAL_PLAYER' };

  const PLAYER_COUNT = 45;
  const MATCH_COUNT = 300;
  const CAPS = [21, 18, 100];
  const TAG_TEXTS = ['神射手', '防守硬', '靠谱队友', '速度怪', '篮板王', '三分准', '全场最拼'];
  const now = new Date();
  const realIds = realPlayers.map(p => p._id);
  const realCount = realIds.length;

  const qaIds = await addMany('players', Array.from({ length: PLAYER_COUNT }, (_, i) => ({
    openid: 'qa_rank_' + i,
    nickName: '排位' + String(i).padStart(2, '0'),
    avatarUrl: '',
    createdAt: now,
    qaTag: TAG
  })));
  const pool = realIds.concat(qaIds);
  const sessionId = await add('sessions', {
    creatorOpenid: realPlayers[0].openid || 'qa_rank_creator',
    assignMode: 'self', teamSize: 4,
    teams: {}, captains: {},
    signed: pool,
    matchIds: [], format: 'round_robin',
    createdAt: now, qaTag: TAG
  });

  const winBias = pool.map((_, idx) => idx < realCount
    ? 4 + (idx % 6)
    : 1 + ((idx - realCount) % 13));
  const scoreBias = pool.map((_, idx) => idx < realCount
    ? 3 + ((idx * 3) % 7)
    : 1 + ((PLAYER_COUNT - 1 - (idx - realCount)) % 13));
  let stride = 5;
  while (gcd(stride, pool.length) !== 1) stride += 2;

  const matchDocs = [];
  for (let k = 0; k < MATCH_COUNT; k++) {
    const start = (k * 7) % pool.length;
    const picks = [];
    for (let j = 0; j < 8; j++) picks.push((start + j * stride) % pool.length);
    const teamA = picks.slice(0, 4);
    const teamB = picks.slice(4, 8);
    const cap = CAPS[k % CAPS.length];
    const biasA = teamA.reduce((s, idx) => s + winBias[idx], 0);
    const biasB = teamB.reduce((s, idx) => s + winBias[idx], 0);
    const aTotal = biasA >= biasB ? cap : cap - 1 - (k % 3);
    const bTotal = biasA >= biasB ? cap - 1 - (k % 3) : cap;
    if (aTotal === bTotal) throw new Error('DRAW_NOT_ALLOWED');
    const ptsA = distribute(aTotal, teamA.map(idx => scoreBias[idx]));
    const ptsB = distribute(bTotal, teamB.map(idx => scoreBias[idx]));
    const parts = {};
    teamA.forEach((idx, j) => { parts[pool[idx]] = part(pool[idx], 'A', ptsA[j], 0, true); });
    teamB.forEach((idx, j) => { parts[pool[idx]] = part(pool[idx], 'B', ptsB[j], 0, true); });
    const date = new Date(Date.UTC(2025, 0, 1) + k * 2 * 86400000);
    matchDocs.push(matchDoc(sessionId, 'A', 'B', parts, true, date, 'group'));
  }
  const matchIds = await addMany('matches', matchDocs);
  await db.collection('sessions').doc(sessionId).update({ data: { matchIds } });

  const ratingDocs = [];
  const tagDocs = [];
  qaIds.forEach((to, i) => {
    const from1 = pool[(i + 1) % pool.length];
    const from2 = pool[(i + 2) % pool.length];
    ratingDocs.push({
      fromPlayerId: from1, toPlayerId: to, score: 3.5 + (i % 3) * 0.5,
      updatedAt: now, qaTag: TAG
    });
    ratingDocs.push({
      fromPlayerId: from2, toPlayerId: to, score: 4.5 - (i % 2) * 0.5,
      updatedAt: now, qaTag: TAG
    });
    const voterCount = 1 + (i % 3);
    const voters = [];
    for (let j = 0; j < voterCount; j++) voters.push(pool[(i + 3 + j) % pool.length]);
    tagDocs.push({
      toPlayerId: to, text: TAG_TEXTS[i % TAG_TEXTS.length],
      voters, createdBy: voters[0], createdAt: now, qaTag: TAG
    });
  });
  await addMany('ratings', ratingDocs);
  await addMany('tags', tagDocs);

  return {
    ok: true, action: 'seedRanking', tag: TAG,
    counts: {
      players: qaIds.length, sessions: 1, matches: matchIds.length,
      ratings: ratingDocs.length, tags: tagDocs.length
    },
    meIds: realIds
  };
}

exports.main = async (event) => {
  const action = (event && event.action) || 'seed';
  try {
    if (action === 'seed') return await seed();
    if (action === 'seedLight') return await seedLight(event);
    if (action === 'seedRanking') return await seedRanking();
    if (action === 'cleanup') return await cleanup();
    if (action === 'listRecent') {
      const since = new Date('2026-12-23T10:00:00Z');
      const data = (await db.collection('sessions').where({ createdAt: _.gte(since) }).limit(50).get()).data;
      return { ok: true, sessions: data.map(s => ({ _id: s._id, qaTag: s.qaTag || '', createdAt: s.createdAt, teamCount: Object.keys(s.teams || {}).length, matchCount: (s.matchIds || []).length, signed: (s.signed || []).length })) };
    }
    if (action === 'deleteById') {
      const id = event.sessionId;
      if (!id) return { ok: false, error: 'NO_ID' };
      const r = await db.collection('sessions').doc(id).remove();
      return { ok: true, removed: (r.stats && r.stats.removed) || 0, id };
    }
    if (action === 'counts') {
      const res = {};
      for (const c of ['players', 'sessions', 'matches', 'ratings', 'tags']) {
        res[c] = (await db.collection(c).limit(1000).get()).data.length;
      }
      return { ok: true, counts: res };
    }
    if (action === 'createUnsignedSelfSession') {
      const qaPlayers = (await db.collection('players').where({ qaTag: TAG }).limit(20).get()).data;
      if (qaPlayers.length < 4) return { ok: false, error: 'NEED_QA_PLAYERS' };
      const picks = qaPlayers.slice(0, 8);
      const half = event && event.half === true ? 2 : 4;
      const a = picks.slice(0, half).map(p => p._id);
      const b = picks.slice(half, half * 2).map(p => p._id);
      const id = await add('sessions', {
        creatorOpenid: 'qa_openid_1', assignMode: 'self', teamSize: 4,
        teams: { A: a, B: b }, captains: { A: null, B: null },
        signed: a.concat(b), matchIds: [], format: 'round_robin',
        createdAt: new Date(), qaTag: TAG
      });
      return { ok: true, sessionId: id };
    }
    return { ok: false, error: 'UNKNOWN_ACTION' };
  } catch (e) {
    return { ok: false, action, error: e.message || String(e) };
  }
};
