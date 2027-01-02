const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const auth = require('./auth');
const meta = require('./session-meta');
const announcements = require('./announcements');
const operatorApp = require('./operator-application');
const registrations = require('./registrations');
const venueDomain = require('./venues');
const courtDomain = require('./courts');
const slotDomain = require('./slots');
const reservationDomain = require('./reservations');
const { deleteSession } = require('./session-delete');
const { fail } = require('./helpers');

const db = cloud.database();
const _ = db.command;
const sessions = db.collection('sessions');
const matches = db.collection('matches');
const players = db.collection('players');
const ratings = db.collection('ratings');
const tags = db.collection('tags');
const feedbacks = db.collection('feedbacks');
const roles = db.collection('roles');
const announcementsCol = db.collection('announcements');
const adminLogs = db.collection('admin_logs');
const venues = db.collection('venues');
const courts = db.collection('courts');
const venueSlots = db.collection('venue_slots');
const venueReservations = db.collection('venue_reservations');

let collectionsReady = null;
async function ensureCollections() {
  if (!collectionsReady) {
    const names = ['sessions', 'matches', 'ratings', 'tags', 'feedbacks', 'roles', 'announcements',
      'admin_logs', 'venues', 'courts', 'venue_slots', 'venue_reservations'];
    collectionsReady = Promise.all(names.map(name =>
      Promise.resolve().then(() => db.createCollection(name)).catch(() => {})
    ));
  }
  return collectionsReady;
}

function matchDate(m) {
  const raw = m.endedAt || m.createdAt;
  return new Date(raw && raw.$date ? raw.$date : raw);
}

function participated(p) {
  return p && (p.active || p.points > 0 || p.fouls > 0);
}

function matchScale(m) {
  const parts = m.parts || {};
  let sa = 0, sb = 0;
  Object.keys(parts).forEach(id => {
    const p = parts[id];
    if (p.team === m.a) sa += p.points || 0;
    else if (p.team === m.b) sb += p.points || 0;
  });
  return Math.max(1, sa, sb);
}

async function getPlayerByOpenid(openid) {
  const res = await players.where({ openid }).limit(1).get();
  return res.data[0] || null;
}

async function requirePlayer(openid) {
  const p = await getPlayerByOpenid(openid);
  if (!p) fail('PLAYER_NOT_FOUND');
  return p;
}

async function summarizePlayer(playerId) {
    const rs = (await ratings.where({ toPlayerId: playerId }).limit(1000).get()).data;
    const ts = (await tags.where({ toPlayerId: playerId }).limit(1000).get()).data;
  const avgRating = rs.length
    ? Math.round((rs.reduce((s, r) => s + r.score, 0) / rs.length) * 10) / 10
    : 0;
  return {
    avgRating,
    ratingCount: rs.length,
    tags: ts.map(t => ({ _id: t._id, text: t.text, count: (t.voters || []).length }))
      .sort((x, y) => y.count - x.count)
  };
}

async function playerProfile(targetId, meId) {
  const rs = (await ratings.where({ toPlayerId: targetId }).limit(1000).get()).data;
  const ts = (await tags.where({ toPlayerId: targetId }).limit(1000).get()).data;
  const nameIds = Array.from(new Set(rs.map(r => r.fromPlayerId).concat(ts.reduce((a, t) => a.concat(t.voters || []), []))));
  const all = nameIds.length
    ? (await players.where({ _id: _.in(nameIds) }).field({ _id: true, nickName: true }).limit(1000).get()).data
    : [];
  const pmap = {};
  all.forEach(p => { pmap[p._id] = p.nickName || '微信用户'; });
  const nameOf = id => pmap[id] || '微信用户';
  const avgRating = rs.length
    ? Math.round((rs.reduce((s, r) => s + r.score, 0) / rs.length) * 10) / 10
    : 0;
  return {
    avgRating,
    ratingCount: rs.length,
    myScore: (rs.find(r => r.fromPlayerId === meId) || {}).score || 0,
    ratings: rs.map(r => ({ fromId: r.fromPlayerId, fromName: nameOf(r.fromPlayerId), score: r.score })),
    tags: ts.map(t => ({
      _id: t._id, text: t.text, count: (t.voters || []).length,
      votedByMe: (t.voters || []).indexOf(meId) >= 0,
      voters: (t.voters || []).map(nameOf)
    })).sort((x, y) => y.count - x.count)
  };
}

async function getSession(id) {
  const res = await sessions.doc(id).get();
  return res.data;
}

async function getMatch(id) {
  const res = await matches.doc(id).get();
  return res.data;
}

function teamKeys(session) { return Object.keys(session.teams); }

function teamSize(session) { return Number(session.teamSize) || 4; }

function nextTeamKey(session) {
  for (let i = 0; i < 26; i++) {
    const key = String.fromCharCode(65 + i);
    if (!session.teams[key]) return key;
  }
  fail('TOO_MANY_TEAMS');
}

function assignedIds(session) {
  return teamKeys(session).reduce((all, t) => all.concat(session.teams[t]), []);
}

function pendingIds(session) {
  return session.signed.filter(id => assignedIds(session).indexOf(id) < 0);
}

function isCreator(session, openid) { return session.creatorOpenid === openid; }

function captainTeam(session, playerId) {
  return teamKeys(session).find(t => session.captains[t] === playerId) || null;
}

function pickOrder(keys) {
  return keys.concat(keys.slice().reverse());
}

function currentPicker(session) {
  const keys = teamKeys(session);
  if (keys.some(t => !session.captains[t])) return '';
  const size = teamSize(session);
  const active = keys.filter(t => session.teams[t].length < size);
  if (!active.length) return '';
  const picked = active.reduce((n, t) =>
    n + Math.max(0, session.teams[t].length - 1), 0);
  const order = pickOrder(active);
  return order[picked % order.length];
}

function makeMatch(session, a, b) {
  const parts = {};
  session.teams[a].concat(session.teams[b]).forEach(id => {
    parts[id] = { playerId: id, team: session.teams[a].indexOf(id) >= 0 ? a : b,
                  points: 0, pts1: 0, pts2: 0, pts3: 0, fouls: 0, active: true };
  });
  return { sessionId: session._id, a, b, parts, winner: null, ended: false, createdAt: new Date() };
}

// 记分分项账本：points === pts1 + 2*pts2 + 3*pts3
// 减分按可凑出的分项组合扣减（优先精确分值，再退化到小面额），不足则返回 null，由调用方拒绝
function planDeduct(part, v) {
  const have = { 1: part.pts1 || 0, 2: part.pts2 || 0, 3: part.pts3 || 0 };
  const plans = {
    1: [[1, 0, 0]],
    2: [[0, 1, 0], [2, 0, 0]],
    3: [[0, 0, 1], [1, 1, 0], [3, 0, 0]]
  };
  for (const [d1, d2, d3] of plans[v] || []) {
    if (d1 <= have[1] && d2 <= have[2] && d3 <= have[3]) {
      return { pts1: -d1, pts2: -d2, pts3: -d3 };
    }
  }
  return null;
}

async function addMatches(docs) {
  const ids = [];
  for (let i = 0; i < docs.length; i += 20) {
    const res = await Promise.all(docs.slice(i, i + 20).map(d => matches.add({ data: d })));
    res.forEach(r => ids.push(r._id));
  }
  return ids;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function rankTeams(matchList, teamKeys) {
  const st = {};
  teamKeys.forEach(t => { st[t] = { wins: 0, games: 0, points: 0 }; });
  matchList.forEach(m => {
    if (m.stage !== 'group' || !m.ended) return;
    [m.a, m.b].forEach(t => {
      if (!st[t]) return;
      st[t].games += 1;
      st[t].points += Object.keys(m.parts).reduce((s, id) => m.parts[id].team === t ? s + m.parts[id].points : s, 0);
    });
    if (st[m.winner]) st[m.winner].wins += 1;
  });
  return teamKeys.slice().sort((x, y) => {
    const wx = st[x].games ? st[x].wins / st[x].games : 0;
    const wy = st[y].games ? st[y].wins / st[y].games : 0;
    if (wy !== wx) return wy - wx;
    const h = matchList.find(m => m.ended && ((m.a === x && m.b === y) || (m.a === y && m.b === x)));
    if (h) return h.winner === y ? 1 : -1;
    if (st[y].points !== st[x].points) return st[y].points - st[x].points;
    return x.localeCompare(y);
  });
}

async function loadSessionPayload(session) {
  const ids = session.signed.slice();
  const list = session.matchIds && session.matchIds.length
    ? (await matches.where({ _id: db.command.in(session.matchIds) }).limit(1000).get()).data
    : [];
  list.forEach(m => Object.keys(m.parts).forEach(id => { if (ids.indexOf(id) < 0) ids.push(id); }));
  const playerMap = {};
  if (ids.length) {
    const found = await players.where({ _id: db.command.in(ids) }).limit(1000).get();
    found.data.forEach(p => { playerMap[p._id] = { nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' }; });
  }
  const sorted = list.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  let standings = null, champion = null;
  if (session.format === 'groups_knockout' && session.groups) {
    standings = {
      G1: rankTeams(list, session.groups.G1),
      G2: rankTeams(list, session.groups.G2)
    };
    if (session.knockoutRound) {
      const last = list.filter(m => m.stage === 'knockout' && m.round === session.knockoutRound);
      if (last.length && last.every(m => m.ended)) {
        const w = last.map(m => m.winner);
        if (w.length === 1) champion = w[0];
        else if (w.length === 0 && session.knockoutBye) champion = session.knockoutBye;
      }
    }
  }
  return {
    session, matches: sorted, playerMap,
    currentPicker: currentPicker(session),
    suggestedTeamCount: Math.floor(pendingIds(session).length / teamSize(session)),
    setupLocked: meta.isSetupLocked(session),
    standings, champion, venue: sessionVenueCard(await activeSessionVenue(session.venueId))
  };
}

async function activeSessionVenue(venueId) {
  if (typeof venueId !== 'string' || !venueId.trim()) return null;
  const res = await venues.where({ _id: venueId.trim(), status: 'active' }).limit(1).get();
  return res.data[0] || null;
}

function sessionVenueCard(venue) {
  if (!venue) return null;
  const loc = venue.location || {};
  return {
    _id: venue._id,
    name: venue.name || '',
    location: { address: loc.address || '', latitude: loc.latitude, longitude: loc.longitude },
    entranceNote: venue.entranceNote || '',
    operatorContact: venue.operatorContact || '',
    contactPhone: venue.contactPhone || '',
    contactWechat: venue.contactWechat || ''
  };
}

async function handle(action, data, openid) {
  if (action === 'login') {
    const found = await players.where({ openid }).limit(1).get();
    if (found.data[0]) return { openid, player: found.data[0] };
    const player = { openid, nickName: '', avatarUrl: '', createdAt: new Date() };
    const added = await players.add({ data: player });
    return { openid, player: Object.assign({ _id: added._id }, player) };
  }

  if (action === 'createSession') {
    const me = await requirePlayer(openid);
    const assignMode = data.assignMode === 'captain' ? 'captain' : 'self';
    const size = Math.min(6, Math.max(2, Number(data.teamSize) || 4));
    const signed = [me._id];
    const details = meta.buildDetailsPatch(data, {});
    const venue = await activeSessionVenue(data.venueId);
    Object.assign(details, meta.buildVenuePatch(data, {}, venue));
    const added = await sessions.add({
      data: Object.assign({ creatorOpenid: openid, assignMode, teamSize: size, teams: {}, captains: {}, signed,
              matchIds: [], createdAt: new Date() }, details)
    });
    const session = await getSession(added._id);
    return await loadSessionPayload(session);
  }

  if (action === 'getSession') {
    await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    return await loadSessionPayload(session);
  }

  if (action === 'deleteSession') {
    await requirePlayer(openid);
    return deleteSession({ sessions, matches }, data, openid);
  }

  if (action === 'updateSessionDetails') {
    await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    const setup = meta.evaluateSetupEdit(data, session);
    const venue = await activeSessionVenue(data.venueId);
    const patch = Object.assign(setup.patch, meta.buildDetailsPatch(data, session),
      meta.buildVenuePatch(data, session, venue));
    if (Object.keys(patch).length) await sessions.doc(session._id).update({ data: patch });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'getSessionSummary') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    const payload = await loadSessionPayload(session);
    const matches = payload.matches || [];
    if (!matches.length || matches.some(m => !m.ended)) fail('SESSION_NOT_ENDED');

    const keys = teamKeys(session);
    const st = {};
    keys.forEach(t => { st[t] = { team: t, wins: 0, games: 0, points: 0, against: 0 }; });
    matches.forEach(m => {
      [m.a, m.b].forEach(t => { if (st[t]) st[t].games += 1; });
      const sa = Object.keys(m.parts).reduce((x, id) => m.parts[id].team === m.a ? x + m.parts[id].points : x, 0);
      const sb = Object.keys(m.parts).reduce((x, id) => m.parts[id].team === m.b ? x + m.parts[id].points : x, 0);
      if (st[m.a]) { st[m.a].points += sa; st[m.a].against += sb; }
      if (st[m.b]) { st[m.b].points += sb; st[m.b].against += sa; }
      if (st[m.winner]) st[m.winner].wins += 1;
    });
    const ranked = keys.slice().sort((x, y) => {
      const wx = st[x].games ? st[x].wins / st[x].games : 0;
      const wy = st[y].games ? st[y].wins / st[y].games : 0;
      if (wy !== wx) return wy - wx;
      const h = matches.find(m => (m.a === x && m.b === y) || (m.a === y && m.b === x));
      if (h) return h.winner === y ? 1 : -1;
      if (st[y].points !== st[x].points) return st[y].points - st[x].points;
      return x.localeCompare(y);
    });
    const rankView = ranked.map((t, i) => ({
      rank: i + 1, team: t, games: st[t].games, wins: st[t].wins,
      winRate: st[t].games ? Math.round(st[t].wins / st[t].games * 1000) / 10 : 0,
      points: st[t].points, against: st[t].against,
      diff: st[t].points - st[t].against
    }));

    const byPlayer = {};
    matches.forEach(m => Object.keys(m.parts).forEach(id => {
      const p = m.parts[id];
      if (!byPlayer[id]) byPlayer[id] = { playerId: id, games: 0, wins: 0, points: 0, pts1: 0, pts2: 0, pts3: 0, fouls: 0, team: p.team };
      if (!p.active && !(p.points > 0) && !(p.fouls > 0)) return;
      byPlayer[id].games += 1;
      if (p.team === m.winner) byPlayer[id].wins += 1;
      byPlayer[id].points += p.points || 0;
      byPlayer[id].pts1 += p.pts1 || 0;
      byPlayer[id].pts2 += p.pts2 || 0;
      byPlayer[id].pts3 += p.pts3 || 0;
      byPlayer[id].fouls += p.fouls || 0;
    }));
    const playerStats = Object.keys(byPlayer).map(id => {
      const ps = byPlayer[id];
      return Object.assign({}, ps, {
        name: (payload.playerMap[id] && payload.playerMap[id].nickName) || ('球员' + id.slice(-4)),
        winRate: ps.games ? Math.round(ps.wins / ps.games * 1000) / 10 : 0
      });
    }).sort((a, b) => b.points - a.points || b.pts3 - a.pts3 || a.name.localeCompare(b.name));

    return {
      summary: {
        sessionId: session._id,
        teamCount: keys.length,
        matchCount: matches.length,
        champion: payload.champion || (rankView[0] ? rankView[0].team : ''),
        rankView,
        playerStats,
        playerMap: payload.playerMap,
        ...meta.sessionDetailsView(session)
      }
    };
  }

  if (action === 'listRegistrations') {
    return registrations.listRegistrationsFor(openid, { players, sessions, db })(data);
  }

  if (action === 'listSessions') {
    const me = await requirePlayer(openid);
    const res = await sessions.where({ signed: me._id }).orderBy('createdAt', 'desc').limit(20).get();
    return { sessions: res.data };
  }

  if (action === 'updateProfile') {
    const me = await requirePlayer(openid);
    const nickName = typeof data.nickName === 'string' ? data.nickName.trim().slice(0, 20) : (me.nickName || '');
    const avatarUrl = typeof data.avatarUrl === 'string' ? data.avatarUrl : (me.avatarUrl || '');
    if (avatarUrl.length > 200000) fail('AVATAR_TOO_LARGE');
    await players.doc(me._id).update({ data: { nickName, avatarUrl } });
    return { player: Object.assign({}, me, { nickName, avatarUrl }) };
  }

  if (action === 'getDashboard') {
    const me = await requirePlayer(openid);
    const now = new Date();
    const period = data.period === 'year' || data.period === 'month' ? data.period : 'all';
    const year = period === 'all' ? 0 : (Number(data.year) || now.getFullYear());
    const month = Number(data.month) || 0;
    const end = period === 'all' ? null : (month ? new Date(year, month, 1) : new Date(year + 1, 0, 1));
    const allMatches = (await matches.where({ ended: true, ['parts.' + me._id]: _.exists(true) }).limit(1000).get()).data;
    const all = allMatches
      .filter(m => !end || matchDate(m) < end);
    const mine = all.filter(m => participated(m.parts && m.parts[me._id]));
    const years = Array.from(new Set(
      allMatches.filter(m => participated(m.parts && m.parts[me._id]))
        .map(m => matchDate(m).getFullYear()).concat(now.getFullYear())
    )).sort((a, b) => b - a);
    const inRange = mine.filter(m => {
      if (period === 'all') return true;
      const d = matchDate(m);
      return d.getFullYear() === year && (!month || d.getMonth() + 1 === month);
    });
    const wins = inRange.filter(m => m.winner === m.parts[me._id].team).length;
    const points = inRange.reduce((s, m) => s + m.parts[me._id].points, 0);
    const fouls = inRange.reduce((s, m) => s + m.parts[me._id].fouls, 0);
    const sess = (await sessions.where({ signed: me._id }).orderBy('createdAt', 'desc').limit(1000).get()).data;
    const capabilities = await auth.resolveCapabilities(openid, roles);
    return {
      player: me,
      isOperator: capabilities.isOperator,
      capabilities,
      profileStats: await summarizePlayer(me._id),
      years,
      statsTruncated: allMatches.length >= 1000,
      stats: {
        period, year, month,
        matches: inRange.length,
        wins,
        winRate: inRange.length ? Math.round(wins / inRange.length * 1000) / 10 : 0,
        points,
        fouls,
        sessionCount: sess.length
      },
      sessions: sess.map(s => ({
        _id: s._id,
        assignMode: s.assignMode,
        teamSize: teamSize(s),
        signedCount: s.signed.length,
        teamCount: teamKeys(s).length,
        matchCount: (s.matchIds || []).length,
        createdAt: s.createdAt,
        myTeam: teamKeys(s).find(t => s.teams[t].indexOf(me._id) >= 0) || '',
        ...meta.sessionDetailsView(s)
      }))
    };
  }

  if (action === 'listMySessions') {
    const me = await requirePlayer(openid);
    const limit = Number(data.limit) > 0 ? Math.min(Number(data.limit), 1000) : 1000;
    const sess = (await sessions.where({ signed: me._id }).orderBy('createdAt', 'desc').limit(limit).get()).data;
    return {
      sessions: sess.map(s => ({
        _id: s._id,
        assignMode: s.assignMode,
        teamSize: teamSize(s),
        signedCount: s.signed.length,
        teamCount: teamKeys(s).length,
        matchCount: (s.matchIds || []).length,
        createdAt: s.createdAt,
        myTeam: teamKeys(s).find(t => s.teams[t].indexOf(me._id) >= 0) || '',
        ...meta.sessionDetailsView(s)
      }))
    };
  }

  if (action === 'listPlayers') {
    const me = await requirePlayer(openid);
    const mySessions = (await sessions.where({ signed: me._id }).limit(1000).get()).data;
    const peerIds = [me._id];
    const peerSeen = new Set(peerIds);
    mySessions.forEach(s => (s.signed || []).forEach(id => {
      if (!peerSeen.has(id)) { peerSeen.add(id); peerIds.push(id); }
    }));
    const allRes = await players.where({ _id: _.in(peerIds) }).limit(1000).get();
    const all = allRes.data;
    const ids = all.map(p => p._id);
    const [rs, ts] = ids.length ? await Promise.all([
      ratings.where({ toPlayerId: _.in(ids) }).limit(1000).get(),
      tags.where({ toPlayerId: _.in(ids) }).limit(1000).get()
    ]) : [{ data: [] }, { data: [] }];
    const byRatings = {}, byTags = {};
    rs.data.forEach(r => { (byRatings[r.toPlayerId] = byRatings[r.toPlayerId] || []).push(r); });
    ts.data.forEach(t => { (byTags[t.toPlayerId] = byTags[t.toPlayerId] || []).push(t); });
    const matchRes = await matches.where({ ended: true }).limit(1000).get();
    const truncated = mySessions.length >= 1000 || allRes.data.length >= 1000 || matchRes.data.length >= 1000
      || rs.data.length >= 1000 || ts.data.length >= 1000;
    const peerSet = new Set(peerIds);
    const stats = {};
    matchRes.data.forEach(m => {
      const parts = m.parts || {};
      const scale = matchScale(m);
      Object.keys(parts).forEach(id => {
        if (!peerSet.has(id) || !participated(parts[id])) return;
        const st = stats[id] || (stats[id] = { games: 0, wins: 0, points: 0, normPoints: 0 });
        const pts = parts[id].points || 0;
        st.games += 1;
        if (parts[id].team === m.winner) st.wins += 1;
        st.points += pts;
        st.normPoints += 21 * pts / scale;
      });
    });
    const r1 = n => Math.round(n * 10) / 10;
    const out = [];
    for (const p of all) {
      const rs1 = byRatings[p._id] || [], ts1 = byTags[p._id] || [];
      const avgRating = rs1.length
        ? Math.round((rs1.reduce((s, r) => s + r.score, 0) / rs1.length) * 10) / 10 : 0;
      const st = stats[p._id] || { games: 0, wins: 0, points: 0, normPoints: 0 };
      out.push(Object.assign({ _id: p._id, nickName: p.nickName || '微信用户', avatarUrl: p.avatarUrl || '' }, {
        avgRating, ratingCount: rs1.length,
        tags: ts1.map(t => ({ _id: t._id, text: t.text, count: (t.voters || []).length }))
          .sort((x, y) => y.count - x.count),
        games: st.games, wins: st.wins,
        winRate: st.games ? r1(st.wins / st.games * 100) : 0,
        avgPoints: st.games ? r1(st.points / st.games) : 0,
        normAvg: st.games ? r1(st.normPoints / st.games) : 0
      }));
    }
    return { players: out, meId: me._id, truncated };
  }

  if (action === 'getPlayerProfile') {
    const me = await requirePlayer(openid);
    const targetId = data.playerId || me._id;
    const target = await players.doc(targetId).get().catch(() => null);
    if (!target || !target.data) fail('PLAYER_NOT_FOUND');
    return {
      player: Object.assign({ _id: target.data._id, nickName: target.data.nickName || '微信用户', avatarUrl: target.data.avatarUrl || '' },
        await playerProfile(targetId, me._id))
    };
  }

  if (action === 'ratePlayer') {
    const me = await requirePlayer(openid);
    const targetId = data.playerId;
    if (!targetId || targetId === me._id) fail('BAD_TARGET');
    const score = Number(data.score);
    if (!(score >= 1 && score <= 5) || Math.round(score * 2) !== score * 2) fail('BAD_SCORE');
    await players.doc(targetId).get().catch(() => fail('PLAYER_NOT_FOUND'));
    const old = (await ratings.where({ fromPlayerId: me._id, toPlayerId: targetId }).get()).data;
    if (old.length) {
      await ratings.doc(old[0]._id).update({ data: { score, updatedAt: new Date() } });
    } else {
      await ratings.add({ data: { fromPlayerId: me._id, toPlayerId: targetId, score, updatedAt: new Date() } });
    }
    return { profile: await playerProfile(targetId, me._id) };
  }

  if (action === 'addTag' || action === 'voteTag') {
    const me = await requirePlayer(openid);
    const targetId = data.playerId;
    if (!targetId || targetId === me._id) fail('BAD_TARGET');
    await players.doc(targetId).get().catch(() => fail('PLAYER_NOT_FOUND'));
    let tag;
    let createdNew = false;
    if (action === 'addTag') {
      const text = typeof data.text === 'string' ? data.text.trim().slice(0, 10) : '';
      if (!text) fail('BAD_TEXT');
      const existing = (await tags.where({ toPlayerId: targetId, text }).get()).data;
      const count = (await tags.where({ toPlayerId: targetId }).get()).data.length;
      if (existing.length) {
        tag = existing[0];
      } else {
        if (count >= 20) fail('TOO_MANY_TAGS');
        const added = await tags.add({ data: { toPlayerId: targetId, text, voters: [me._id], createdBy: me._id, createdAt: new Date() } });
        tag = { _id: added._id, text, voters: [me._id] };
        createdNew = true;
      }
    } else {
      const found = await tags.doc(data.tagId).get().catch(() => null);
      if (!found || !found.data || found.data.toPlayerId !== targetId) fail('TAG_NOT_FOUND');
      tag = found.data;
    }
    if (!createdNew) {
      const voters = tag.voters || [];
      const i = voters.indexOf(me._id);
      if (i >= 0) voters.splice(i, 1); else voters.push(me._id);
      await tags.doc(tag._id).update({ data: { voters } });
    }
    return { profile: await playerProfile(targetId, me._id) };
  }

  if (action === 'joinSession') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.signed.indexOf(me._id) < 0) {
      await sessions.doc(session._id).update({ data: { signed: db.command.push(me._id) } });
    }
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'leaveSession') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (isCreator(session, openid)) fail('CREATOR_CANNOT_LEAVE');
    const signed = (session.signed || []).filter(id => id !== me._id);
    const teams = {};
    let leftTeam = false;
    teamKeys(session).forEach(t => {
      const members = session.teams[t] || [];
      teams[t] = members.filter(id => id !== me._id);
      if (teams[t].length !== members.length) leftTeam = true;
    });
    const captains = {};
    let wasCaptain = false;
    Object.keys(session.captains || {}).forEach(t => {
      const id = session.captains[t];
      if (id === me._id) wasCaptain = true;
      else if (id) captains[t] = id;
    });
    const patch = { signed };
    if (leftTeam) patch.teams = teams;
    if (wasCaptain) patch.captains = captains;
    await sessions.doc(session._id).update({ data: patch });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'joinTeam') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.assignMode !== 'self') fail('CAPTAIN_MODE_NO_SELF_JOIN');
    const t = data.team;
    if (!session.teams[t]) fail('BAD_TEAM');
    if (session.teams[t].length >= teamSize(session) && session.teams[t].indexOf(me._id) < 0) fail('TEAM_FULL');
    teamKeys(session).forEach(k => {
      session.teams[k] = session.teams[k].filter(id => id !== me._id);
    });
    session.teams[t].push(me._id);
    if (session.signed.indexOf(me._id) < 0) session.signed.push(me._id);
    await sessions.doc(session._id).update({ data: { teams: session.teams, signed: session.signed } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'leaveTeam') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.assignMode !== 'self') fail('CAPTAIN_MODE_NO_SELF_LEAVE');
    const t = data.team;
    if (!session.teams[t]) fail('BAD_TEAM');
    session.teams[t] = session.teams[t].filter(id => id !== me._id);
    await sessions.doc(session._id).update({ data: { teams: session.teams } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'appointCaptain') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    if (session.assignMode !== 'captain') fail('NOT_CAPTAIN_MODE');
    const slot = teamKeys(session).find(t => !session.captains[t]);
    if (!slot) fail('CAPTAINS_FULL');
    const id = data.playerId;
    if (session.signed.indexOf(id) < 0 || assignedIds(session).indexOf(id) >= 0) fail('NOT_IN_PENDING');
    session.teams[slot].push(id);
    session.captains[slot] = id;
    await sessions.doc(session._id).update({ data: { teams: session.teams, captains: session.captains } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'removeCaptain') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    const t = data.team;
    if (!session.captains || !session.captains[t]) fail('NO_CAPTAIN');
    const id = session.captains[t];
    session.teams[t] = session.teams[t].filter(x => x !== id);
    session.captains[t] = null;
    await sessions.doc(session._id).update({ data: { teams: session.teams, captains: session.captains } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'captainPick' || action === 'captainRemove') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.assignMode !== 'captain') fail('NOT_CAPTAIN_MODE');
    const myTeam = captainTeam(session, me._id);
    if (!myTeam) fail('NOT_CAPTAIN');
    if (teamKeys(session).some(t => !session.captains[t])) fail('CAPTAINS_NOT_FULL');
    if (action === 'captainPick' && myTeam !== currentPicker(session)) fail('NOT_YOUR_TURN');
    const id = data.playerId;
    if (action === 'captainPick') {
      if (session.signed.indexOf(id) < 0 || assignedIds(session).indexOf(id) >= 0) fail('NOT_IN_PENDING');
      if (session.teams[myTeam].length >= teamSize(session)) fail('TEAM_FULL');
      session.teams[myTeam].push(id);
    } else {
      if (id === me._id) fail('CANNOT_REMOVE_CAPTAIN');
      session.teams[myTeam] = session.teams[myTeam].filter(x => x !== id);
    }
    await sessions.doc(session._id).update({ data: { teams: session.teams } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'createTeamsByCount' || action === 'createTeam' || action === 'addTeamMember') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    const size = teamSize(session);

    if (action === 'createTeam') {
      const key = nextTeamKey(session);
      session.teams[key] = [];
      session.captains[key] = null;
    } else if (action === 'createTeamsByCount') {
      const pending = pendingIds(session);
      const count = Math.floor(pending.length / size);
      if (count < 1) fail('NOT_ENOUGH_PLAYERS');
      for (let i = 0; i < count; i++) {
        const key = nextTeamKey(session);
        const group = pending.slice(i * size, (i + 1) * size);
        session.teams[key] = group;
        session.captains[key] = session.assignMode === 'captain' ? group[0] : null;
      }
    } else if (action === 'addTeamMember') {
      const t = data.team, id = data.playerId;
      if (!session.teams[t]) fail('BAD_TEAM');
      if (session.teams[t].length >= size) fail('TEAM_FULL');
      if (session.signed.indexOf(id) < 0 || assignedIds(session).indexOf(id) >= 0) fail('NOT_IN_PENDING');
      if (session.assignMode === 'captain' && t !== currentPicker(session)) fail('NOT_YOUR_TURN');
      session.teams[t].push(id);
    }
    await sessions.doc(session._id).update({ data: { teams: session.teams, captains: session.captains } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'generateMatches') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    let created = [];
    const keys = teamKeys(session);
    const oldIds = session.matchIds || [];
    let finishedIds = [];
    if (oldIds.length) {
      const old = (await matches.where({ _id: db.command.in(oldIds) }).get()).data;
      if (old.some(m => m.ended || m.startedAt)) fail('SCHEDULE_LOCKED');
      finishedIds = old.filter(m => m.ended).map(m => m._id);
      const unfinished = old.filter(m => !m.ended).map(m => m._id);
      if (unfinished.length) await matches.where({ _id: db.command.in(unfinished) }).remove();
    }
    const format = data.format === 'groups_knockout' ? 'groups_knockout' : 'round_robin';
    const update = { format, knockoutRound: 0, knockoutBye: db.command.remove() };
    if (format === 'groups_knockout') {
      if (keys.length < 4) fail('TOO_FEW_TEAMS');
      const n = Math.min(Math.floor(keys.length / 2), Math.max(1, Number(data.advanceCount) || 2));
      const s = shuffle(keys);
      const half = Math.ceil(s.length / 2);
      const g1 = s.slice(0, half), g2 = s.slice(half);
      update.groups = { G1: g1, G2: g2 };
      update.advanceCount = n;
      const pairs = [];
      [['G1', g1], ['G2', g2]].forEach(([group, list]) => {
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) pairs.push([list[i], list[j], group]);
        }
      });
      const docs = pairs.map((p, i) => Object.assign(makeMatch(session, p[0], p[1]),
        { stage: 'group', round: 1, group: p[2], slot: i }));
      created.push(...await addMatches(docs));
    } else {
      update.groups = db.command.remove();
      update.advanceCount = db.command.remove();
      const docs = [];
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          docs.push(Object.assign(makeMatch(session, keys[i], keys[j]),
            { stage: 'group', round: 1, slot: docs.length }));
        }
      }
      created.push(...await addMatches(docs));
    }
    update.matchIds = finishedIds.concat(created);
    await sessions.doc(session._id).update({ data: update });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'appendTeamMatches') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    const oldIds = session.matchIds || [];
    const old = oldIds.length
      ? (await matches.where({ _id: db.command.in(oldIds) }).get()).data : [];
    const scheduled = [];
    old.forEach(m => { [m.a, m.b].forEach(t => { if (scheduled.indexOf(t) < 0) scheduled.push(t); }); });
    const keys = teamKeys(session);
    const newKeys = keys.filter(t => scheduled.indexOf(t) < 0);
    if (!newKeys.length) fail('NO_NEW_TEAMS');

    const created = [];
    const update = {};
    if (session.format === 'groups_knockout') {
      if (session.knockoutRound) fail('KNOCKOUT_LOCKED');
      if (!session.groups) fail('BAD_GROUPS');
      let docOffset = 0;
      for (const t of newKeys) {
        const half = session.groups.G1.length < session.groups.G2.length ? 'G1'
          : session.groups.G2.length < session.groups.G1.length ? 'G2'
          : (Math.random() < 0.5 ? 'G1' : 'G2');
        const list = session.groups[half];
        const docs = list.map(other => Object.assign(makeMatch(session, t, other),
          { stage: 'group', round: 1, group: half, slot: created.length + docOffset }));
        docOffset += docs.length;
        created.push(...await addMatches(docs));
        list.push(t);
      }
      update.groups = session.groups;
    } else {
      const all = scheduled.concat(newKeys);
      const docs = [];
      for (const t of newKeys) {
        for (const other of all) {
          if (other === t) continue;
          docs.push(Object.assign(makeMatch(session, t, other),
            { stage: 'group', round: 1, slot: docs.length }));
        }
      }
      created.push(...await addMatches(docs));
    }
    update.matchIds = oldIds.concat(created);
    await sessions.doc(session._id).update({ data: update });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'generateKnockout') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    if (session.format !== 'groups_knockout') fail('NOT_KNOCKOUT_FORMAT');
    const all = (session.matchIds || []).length
      ? (await matches.where({ _id: db.command.in(session.matchIds) }).get()).data : [];
    const created = [];
    let nextRound, bye = null;

    if (!session.knockoutRound) {
      const groupMatches = all.filter(m => m.stage === 'group');
      if (groupMatches.some(m => !m.ended)) fail('GROUP_NOT_FINISHED');
      const n = Number(session.advanceCount) || 2;
      const r1 = rankTeams(groupMatches, session.groups.G1).slice(0, n);
      const r2 = rankTeams(groupMatches, session.groups.G2).slice(0, n);
      const docs = r1.map((t, i) => Object.assign(makeMatch(session, t, r2[n - 1 - i]),
        { stage: 'knockout', round: 1, slot: i }));
      created.push(...await addMatches(docs));
      nextRound = 1;
    } else {
      const cur = session.knockoutRound;
      const curMatches = all.filter(m => m.stage === 'knockout' && m.round === cur)
        .sort((x, y) => (x.slot || 0) - (y.slot || 0));
      if (curMatches.some(m => !m.ended)) fail('KNOCKOUT_NOT_FINISHED');
      const winners = curMatches.map(m => m.winner);
      if (session.knockoutBye) winners.push(session.knockoutBye);
      if (winners.length <= 1) fail('CHAMPION_READY');
      const docs = [];
      for (let i = 0; i + 1 < winners.length; i += 2) {
        docs.push(Object.assign(makeMatch(session, winners[i], winners[i + 1]),
          { stage: 'knockout', round: cur + 1, slot: docs.length }));
      }
      created.push(...await addMatches(docs));
      if (winners.length % 2 === 1) bye = winners[winners.length - 1];
      nextRound = cur + 1;
    }
    const nextUpdate = { knockoutRound: nextRound, matchIds: (session.matchIds || []).concat(created) };
    if (bye) nextUpdate.knockoutBye = bye;
    else nextUpdate.knockoutBye = db.command.remove();
    await sessions.doc(session._id).update({ data: nextUpdate });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (['getMatch', 'startMatch', 'matchJoin', 'matchToggle', 'matchAdjust', 'endMatch'].indexOf(action) >= 0) {
    const m = await getMatch(data.matchId);
    if (action !== 'getMatch') await requirePlayer(openid);
    if (m.ended && action !== 'getMatch') fail('MATCH_ENDED');
    const _ = db.command;
    if (action === 'matchJoin') {
      const id = data.playerId, t = data.team;
      if (t !== m.a && t !== m.b) fail('BAD_TEAM');
      await players.doc(id).get().catch(() => fail('PLAYER_NOT_FOUND'));
      const r = await matches.where({ _id: m._id, ended: false }).update({
        data: { ['parts.' + id]: { playerId: id, team: t, points: 0, pts1: 0, pts2: 0, pts3: 0, fouls: 0, active: true } }
      });
      if (!r || !r.stats || !r.stats.updated) fail('MATCH_ENDED');
    } else if (action === 'matchToggle') {
      const p = m.parts[data.playerId];
      if (!p) fail('NO_PARTICIPATION');
      const r = await matches.where({ _id: m._id, ended: false }).update({
        data: { ['parts.' + data.playerId + '.active']: !p.active }
      });
      if (!r || !r.stats || !r.stats.updated) fail('MATCH_ENDED');
    } else if (action === 'matchAdjust') {
      const p = m.parts[data.playerId];
      if (!p || !p.active) fail('NO_ACTIVE_PARTICIPATION');
      const mode = data.mode;
      const path = 'parts.' + data.playerId + '.';
      const activeGuard = { _id: m._id, ended: false, [path + 'active']: true };
      if (mode === 'add' || mode === 'sub') {
        const v = Number(data.value);
        if (v !== 1 && v !== 2 && v !== 3) fail('BAD_VALUE');
        const bucket = v === 1 ? 'pts1' : v === 2 ? 'pts2' : 'pts3';
        const patch = { [path + 'points']: _.inc(mode === 'add' ? v : -v) };
        const where = Object.assign({}, activeGuard, { [path + 'points']: _.gte(mode === 'sub' ? v : 0) });
        if (mode === 'add') {
          patch[path + bucket] = _.inc(1);
        } else {
          const delta = planDeduct(p, v);
          if (!delta) fail('INSUFFICIENT_POINTS');
          Object.keys(delta).forEach(k => {
            if (delta[k] !== 0) {
              patch[path + k] = _.inc(delta[k]);
              where[path + k] = _.gte(-delta[k]);
            }
          });
        }
        const r = await matches.where(where).update({ data: patch });
        if (!r || !r.stats || !r.stats.updated) fail('SCORE_CONFLICT');
      } else if (mode === 'foul+') {
        const r = await matches.where(activeGuard).update({ data: { [path + 'fouls']: _.inc(1) } });
        if (!r || !r.stats || !r.stats.updated) fail('PARTICIPATION_CONFLICT');
      } else if (mode === 'foul-') {
        const r = await matches.where(Object.assign({}, activeGuard, { [path + 'fouls']: _.gte(1) }))
          .update({ data: { [path + 'fouls']: _.inc(-1) } });
        if (!r || !r.stats || !r.stats.updated) fail('NO_FOUL');
      } else fail('BAD_MODE');
    } else if (action === 'startMatch') {
      if (!m.startedAt) {
        const r = await matches.where({ _id: m._id, ended: false }).update({ data: { startedAt: new Date() } });
        if (!r || !r.stats || !r.stats.updated) fail('MATCH_ENDED');
      }
    } else if (action === 'endMatch') {
      const sum = t => Object.keys(m.parts).reduce((s, id) => m.parts[id].team === t ? s + m.parts[id].points : s, 0);
      const a = sum(m.a), b = sum(m.b);
      if (a === b) fail('DRAW_NOT_ALLOWED');
      const winner = a > b ? m.a : m.b;
      const endedAt = new Date();
      const r = await matches.where({ _id: m._id, ended: false }).update({ data: { winner, ended: true, endedAt } });
      if (!r || !r.stats || !r.stats.updated) fail('MATCH_ENDED');
    }
    const fresh = await getMatch(m._id);
    const pids = Object.keys(fresh.parts);
    const found = pids.length ? (await players.where({ _id: db.command.in(pids) }).limit(1000).get()).data : [];
    const playerMap = {};
    found.forEach(p => { playerMap[p._id] = { nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' }; });
    let allPlayers = [];
    // 轮询热路径只读本场参与球员；候选名单按需拉取，避免每 4s 全表扫描 1000 条球员档案
    if (action === 'getMatch' && data.includeCandidates) {
      allPlayers = (await players.field({ _id: true, nickName: true, avatarUrl: true }).limit(1000).get()).data;
      allPlayers.forEach(p => {
        if (!playerMap[p._id]) playerMap[p._id] = { nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' };
      });
    }
    return { match: fresh, playerMap, allPlayers };
  }

  if (action === 'submitFeedback') {
    const content = typeof data.content === 'string' ? data.content.trim() : '';
    if (!content || content.length > 1000) fail('BAD_CONTENT');
    const wechatId = typeof data.wechatId === 'string' ? data.wechatId.trim() : '';
    if (wechatId.length > 40) fail('BAD_WECHAT_ID');
    const attachment = data.attachment;
    if (!Array.isArray(attachment) || attachment.length > 3 || !attachment.every(f =>
      typeof f === 'string' && f.length <= 200000 && f.indexOf('cloud://') === 0
      && f.indexOf('/avatars/feedback/' + openid + '-') > 0
      && /\.[a-zA-Z0-9]+$/.test(f))) fail('BAD_ATTACHMENT');
    const added = await feedbacks.add({
      data: { content, attachment, wechatId, openid, createdAt: new Date() }
    });
    return { feedbackId: added._id };
  }

  if (action === 'listFeedbacks') {
    auth.requireOperator(openid);
    const res = await feedbacks.orderBy('createdAt', 'desc').limit(100).get();
    return { feedbacks: res.data, truncated: res.data.length >= 100 };
  }

  if (action === 'getAnnouncementBanner') return announcements.getBanner(announcementsCol);
  if (action === 'listAnnouncements') return announcements.list(announcementsCol, data, openid);
  if (action === 'createAnnouncement') return announcements.create(announcementsCol, data, openid, new Date());
  if (action === 'updateAnnouncement') return announcements.update(announcementsCol, data, openid, new Date());
  if (action === 'setAnnouncementStatus') return announcements.setStatus(announcementsCol, data, openid, new Date());

  if (action === 'applyVenueOperator') {
    await requirePlayer(openid);
    const fields = operatorApp.normalizeOperatorApplication(data);
    const existing = (await roles.where({ openid, role: 'venue_operator' }).limit(1).get()).data[0] || null;
    const decision = operatorApp.applyDecision(existing, fields, new Date());
    if (decision.create) {
      const added = await roles.add({ data: Object.assign({ openid }, decision.doc) });
      return { applicationId: added._id };
    }
    await roles.doc(decision.id).update({ data: operatorApp.toUpdateData(decision, () => _.remove()) });
    return { applicationId: decision.id };
  }

  if (action === 'listVenueApplications') {
    auth.requireOperator(openid);
    const res = await roles.where({ role: 'venue_operator' }).orderBy('createdAt', 'desc').limit(100).get();
    return { applications: res.data, truncated: res.data.length >= 100 };
  }

  if (action === 'approveVenueOperator') {
    auth.requireOperator(openid);
    const targetOpenid = typeof data.openid === 'string' ? data.openid.trim() : '';
    const role = (await roles.where({ openid: targetOpenid, role: 'venue_operator' }).limit(1).get()).data[0] || null;
    const now = new Date();
    const decision = operatorApp.approveDecision(role, now, openid);
    await roles.doc(role._id).update({ data: operatorApp.toUpdateData(decision, () => _.remove()) });
    await adminLogs.add({ data: operatorApp.logEntry(openid, 'approveVenueOperator', 'role', role._id,
      '审批通过场地运营者入驻申请：' + targetOpenid, now) });
    return { role: (await roles.doc(role._id).get()).data };
  }

  if (action === 'disableVenueOperator') {
    auth.requireOperator(openid);
    const targetOpenid = typeof data.openid === 'string' ? data.openid.trim() : '';
    const role = (await roles.where({ openid: targetOpenid, role: 'venue_operator' }).limit(1).get()).data[0] || null;
    const now = new Date();
    const reason = typeof data.reviewReason === 'string' ? data.reviewReason : data.reason;
    const decision = operatorApp.disableDecision(role, reason, now, openid);
    await roles.doc(role._id).update({ data: operatorApp.toUpdateData(decision, () => _.remove()) });
    await adminLogs.add({ data: operatorApp.logEntry(openid, 'disableVenueOperator', 'role', role._id,
      '停用或拒绝场地运营者：' + targetOpenid + (decision.set.reviewReason ? '，原因：' + decision.set.reviewReason : ''), now) });
    return { role: (await roles.doc(role._id).get()).data };
  }

  if (action === 'grantVenueAccess') {
    auth.requireOperator(openid);
    const targetOpenid = typeof data.openid === 'string' ? data.openid.trim() : '';
    const role = (await roles.where({ openid: targetOpenid, role: 'venue_operator' }).limit(1).get()).data[0] || null;
    const now = new Date();
    const decision = operatorApp.grantDecision(role, data.venueIds, now);
    await roles.doc(role._id).update({ data: operatorApp.toUpdateData(decision, () => _.remove()) });
    await adminLogs.add({ data: operatorApp.logEntry(openid, 'grantVenueAccess', 'role', role._id,
      '追加场馆授权：' + targetOpenid + '，' + decision.set.venueIds.join(','), now) });
    return { role: (await roles.doc(role._id).get()).data };
  }

  const venueCollections = { venues, courts, venueSlots, venueReservations, roles, adminLogs,
    remove: () => _.remove(), commands: { range: (lo, hi) => _.and(_.gte(lo), _.lte(hi)) } };
  if (action === 'createVenue') return venueDomain.createVenue(venueCollections, data, openid, new Date());
  if (action === 'updateVenue') return venueDomain.updateVenue(venueCollections, data, openid, new Date());
  if (action === 'reviewVenue') return venueDomain.reviewVenue(venueCollections, data, openid, new Date());
  if (action === 'resubmitVenue') return venueDomain.resubmitVenue(venueCollections, data, openid, new Date());
  if (action === 'listVenues') return venueDomain.listVenues(venueCollections, data, openid, new Date());
  if (action === 'getVenueDetail') return venueDomain.getVenueDetail(venueCollections, data, openid, new Date());
  if (action === 'transferVenueOwner') return venueDomain.transferVenueOwner(venueCollections, data, openid, new Date());
  if (action === 'setVenueStatus') return venueDomain.setVenueStatus(venueCollections, data, openid, new Date());
  if (action === 'listNearbyVenues') return venueDomain.listNearbyVenues(venueCollections, data);
  const courtCollections = {
    venues, courts, venueSlots, venueReservations, roles, remove: () => _.remove()
  };
  if (action === 'listVenueCourts') return courtDomain.listVenueCourts(courtCollections, data, openid);
  if (action === 'addCourt') return courtDomain.addCourt(courtCollections, data, openid, new Date());
  if (action === 'updateCourt') return courtDomain.updateCourt(courtCollections, data, openid, new Date());
  if (action === 'reorderCourts') return courtDomain.reorderCourts(courtCollections, data, openid, new Date());
  if (action === 'deleteCourt') return courtDomain.deleteCourt(courtCollections, data, openid, new Date());
  if (action === 'setCourtStatus') return courtDomain.setCourtStatus(courtCollections, data, openid, new Date());

  if (action === 'checkVenueDuplicate') {
    await requirePlayer(openid);
    return venueDomain.checkVenueDuplicate(venueCollections, data);
  }
  if (action === 'submitVenue') {
    await requirePlayer(openid);
    return venueDomain.submitVenue(venueCollections, data, openid, new Date());
  }
  if (action === 'claimVenue') return venueDomain.claimVenue(venueCollections, data, openid, new Date());

  const slotCollections = Object.assign({}, courtCollections, { requireManager: venueDomain.requireManager });
  if (action === 'getVenueSlots') return slotDomain.getVenueSlots(slotCollections, data, openid, new Date());
  if (action === 'blockVenueSlot') return slotDomain.blockVenueSlot(slotCollections, data, openid, new Date());
  if (action === 'unblockVenueSlot') return slotDomain.unblockVenueSlot(slotCollections, data, openid, new Date());

  const reservationCollections = Object.assign({}, slotCollections, { adminLogs, in: list => _.in(list) });
  if (action === 'applyReservation') {
    await requirePlayer(openid);
    return reservationDomain.applyReservation(reservationCollections, data, openid, new Date());
  }
  if (action === 'confirmReservation') return reservationDomain.confirmReservation(reservationCollections, data, openid, new Date());
  if (action === 'rejectReservation') return reservationDomain.rejectReservation(reservationCollections, data, openid, new Date());
  if (action === 'cancelReservation') return reservationDomain.cancelReservation(reservationCollections, data, openid, new Date());
  if (action === 'listReservations') return reservationDomain.listReservations(reservationCollections, data, openid, new Date());

  fail('UNKNOWN_ACTION');
}

exports.listRegistrations = registrations.listRegistrations;
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { error: 'NO_OPENID' };
  try {
    const input = event || {};
    if (input.action !== 'login') await ensureCollections();
    const result = await handle(input.action, input.data || {}, OPENID);
    return Object.assign({ ok: true }, result);
  } catch (e) {
    const out = { ok: false, error: e.message || String(e) };
    if (e.duplicates) out.duplicates = e.duplicates;
    if (e.truncated) out.truncated = true;
    return out;
  }
};
