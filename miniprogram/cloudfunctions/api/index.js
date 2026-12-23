const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const sessions = db.collection('sessions');
const matches = db.collection('matches');
const players = db.collection('players');

let collectionsReady = false;
async function ensureCollections() {
  if (collectionsReady) return;
  for (const name of ['sessions', 'matches']) {
    try { await db.createCollection(name); } catch (e) {}
  }
  collectionsReady = true;
}

function fail(msg) { throw new Error(msg); }

async function getPlayerByOpenid(openid) {
  const res = await players.where({ openid }).limit(1).get();
  return res.data[0] || null;
}

async function requirePlayer(openid) {
  const p = await getPlayerByOpenid(openid);
  if (!p) fail('PLAYER_NOT_FOUND');
  return p;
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

function pickOrder(session) {
  const keys = teamKeys(session);
  return keys.concat(keys.slice().reverse());
}

function currentPicker(session) {
  const keys = teamKeys(session);
  if (keys.some(t => !session.captains[t])) return '';
  const picked = keys.reduce((n, t) =>
    n + Math.max(0, session.teams[t].length - (session.captains[t] ? 1 : 0)), 0);
  const order = pickOrder(session);
  return order[picked % order.length];
}

function makeMatch(session, a, b) {
  const parts = {};
  session.teams[a].concat(session.teams[b]).forEach(id => {
    parts[id] = { playerId: id, team: session.teams[a].indexOf(id) >= 0 ? a : b,
                  points: 0, fouls: 0, active: true };
  });
  return { sessionId: session._id, a, b, parts, winner: null, ended: false, createdAt: new Date() };
}

async function loadSessionPayload(session) {
  const ids = session.signed.slice();
  const list = session.matchIds && session.matchIds.length
    ? (await matches.where({ _id: db.command.in(session.matchIds) }).get()).data
    : [];
  list.forEach(m => Object.keys(m.parts).forEach(id => { if (ids.indexOf(id) < 0) ids.push(id); }));
  const playerMap = {};
  if (ids.length) {
    const found = await players.where({ _id: db.command.in(ids) }).get();
    found.data.forEach(p => { playerMap[p._id] = { nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' }; });
  }
  const sorted = list.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  return { session, matches: sorted, playerMap, currentPicker: currentPicker(session) };
}

async function handle(action, data, openid) {
  if (action === 'createSession') {
    const me = await requirePlayer(openid);
    const assignMode = data.assignMode === 'captain' ? 'captain' : 'self';
    const teamCount = Math.min(4, Math.max(2, Number(data.teamCount) || 4));
    const letters = ['A', 'B', 'C', 'D'].slice(0, teamCount);
    const teams = {}, captains = {};
    letters.forEach(t => { teams[t] = []; captains[t] = null; });
    const signed = [me._id];
    if (assignMode === 'self') teams.A.push(me._id);
    const added = await sessions.add({
      data: { creatorOpenid: openid, assignMode, teams, captains, signed,
              matchIds: [], createdAt: new Date() }
    });
    const session = await getSession(added._id);
    return await loadSessionPayload(session);
  }

  if (action === 'getSession') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    return await loadSessionPayload(session);
  }

  if (action === 'listSessions') {
    await requirePlayer(openid);
    const res = await sessions.where({ creatorOpenid: openid }).orderBy('createdAt', 'desc').limit(20).get();
    return { sessions: res.data };
  }

  if (action === 'joinSession') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.assignMode !== 'captain') fail('SELF_MODE_USE_JOIN_TEAM');
    if (session.signed.indexOf(me._id) < 0) {
      await sessions.doc(session._id).update({ data: { signed: db.command.push(me._id) } });
    }
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'joinTeam') {
    const me = await requirePlayer(openid);
    const session = await getSession(data.sessionId);
    if (session.assignMode !== 'self') fail('CAPTAIN_MODE_NO_SELF_JOIN');
    const t = data.team;
    if (!session.teams[t]) fail('BAD_TEAM');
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
      session.teams[myTeam].push(id);
    } else {
      if (id === me._id) fail('CANNOT_REMOVE_CAPTAIN');
      session.teams[myTeam] = session.teams[myTeam].filter(x => x !== id);
    }
    await sessions.doc(session._id).update({ data: { teams: session.teams } });
    return await loadSessionPayload(await getSession(session._id));
  }

  if (action === 'generateMatches' || action === 'addManualMatch') {
    const session = await getSession(data.sessionId);
    if (!isCreator(session, openid)) fail('NOT_CREATOR');
    let created = [];
    if (action === 'generateMatches') {
      if (pendingIds(session).length) fail('PENDING_PLAYERS');
      const keys = teamKeys(session);
      if (session.matchIds && session.matchIds.length) {
        await matches.where({ _id: db.command.in(session.matchIds) }).remove();
      }
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          created.push((await matches.add({ data: makeMatch(session, keys[i], keys[j]) }))._id);
        }
      }
      await sessions.doc(session._id).update({ data: { matchIds: created } });
    } else {
      const a = data.a, b = data.b;
      if (!session.teams[a] || !session.teams[b] || a === b) fail('BAD_TEAM');
      created.push((await matches.add({ data: makeMatch(session, a, b) }))._id);
      await sessions.doc(session._id).update({ data: { matchIds: db.command.push(created[0]) } });
    }
    return await loadSessionPayload(await getSession(session._id));
  }

  if (['getMatch', 'startMatch', 'matchJoin', 'matchToggle', 'matchAdjust', 'endMatch'].indexOf(action) >= 0) {
    const m = await getMatch(data.matchId);
    if (action !== 'getMatch') {
      const session = await getSession(m.sessionId);
      if (!isCreator(session, openid)) fail('NOT_CREATOR');
    }
    if (action === 'matchJoin') {
      const id = data.playerId, t = data.team;
      if (t !== m.a && t !== m.b) fail('BAD_TEAM');
      m.parts[id] = { playerId: id, team: t, points: 0, fouls: 0, active: true };
      await matches.doc(m._id).update({ data: { parts: m.parts } });
    } else if (action === 'matchToggle') {
      const p = m.parts[data.playerId];
      if (!p) fail('NO_PARTICIPATION');
      p.active = !p.active;
      await matches.doc(m._id).update({ data: { parts: m.parts } });
    } else if (action === 'matchAdjust') {
      const p = m.parts[data.playerId];
      if (!p || !p.active) fail('NO_ACTIVE_PARTICIPATION');
      const mode = data.mode;
      if (mode === 'add' || mode === 'sub') {
        const v = Number(data.value);
        if (v !== 1 && v !== 2 && v !== 3) fail('BAD_VALUE');
        p.points = mode === 'add' ? p.points + v : Math.max(0, p.points - v);
      } else if (mode === 'foul+') {
        p.fouls += 1;
      } else if (mode === 'foul-') {
        p.fouls = Math.max(0, p.fouls - 1);
      } else fail('BAD_MODE');
      await matches.doc(m._id).update({ data: { parts: m.parts } });
    } else if (action === 'endMatch') {
      const sum = t => Object.keys(m.parts).reduce((s, id) => m.parts[id].team === t ? s + m.parts[id].points : s, 0);
      const a = sum(m.a), b = sum(m.b);
      if (a === b) fail('DRAW_NOT_ALLOWED');
      m.winner = a > b ? m.a : m.b;
      m.ended = true;
      await matches.doc(m._id).update({ data: { winner: m.winner, ended: true } });
    }
    const fresh = await getMatch(m._id);
    const pids = Object.keys(fresh.parts);
    const found = pids.length ? (await players.where({ _id: db.command.in(pids) }).get()).data : [];
    const playerMap = {};
    found.forEach(p => { playerMap[p._id] = { nickName: p.nickName || '', avatarUrl: p.avatarUrl || '' }; });
    let allPlayers = [];
    if (action === 'getMatch') {
      allPlayers = (await players.get()).data.map(p => ({ _id: p._id }));
    }
    return { match: fresh, playerMap, allPlayers };
  }

  fail('UNKNOWN_ACTION');
}

exports.main = async (event) => {
  await ensureCollections();
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { error: 'NO_OPENID' };
  try {
    const result = await handle(event.action, event.data || {}, OPENID);
    return Object.assign({ ok: true }, result);
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
};
