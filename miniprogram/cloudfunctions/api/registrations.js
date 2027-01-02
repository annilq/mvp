const { requireOperator } = require('./auth');

function iso(value) {
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}

// 逐页按 _id 取完整集合。只请求明确字段，避免该环境中的隐式投影或 skip 行为丢字段。
async function readAll(collection, fields, command) {
  const pageSize = 1000;
  try {
    const first = await collection.orderBy('_id', 'asc').limit(pageSize).field({ _id: true, ...fields }).get();
    const docs = (first.data || []).slice();
    if (docs.length < pageSize) return { docs, truncated: false };
    let after = docs[docs.length - 1]._id;
    for (;;) {
      const res = await collection.where({ _id: command.gt(after) }).orderBy('_id', 'asc').limit(pageSize)
        .field({ _id: true, ...fields }).get();
      const page = res.data || [];
      if (!page.length) break;
      docs.push(...page);
      if (page.length < pageSize) break;
      after = page[page.length - 1]._id;
    }
    return { docs, truncated: false };
  } catch (e) {
    return { docs: [], truncated: true };
  }
}

function joinStats(players, sessions) {
  const joined = new Set();
  const latest = new Map();
  let missingRoster = false;
  for (const session of sessions) {
    if (!Array.isArray(session.signed)) {
      missingRoster = true;
      continue;
    }
    const at = Date.parse(iso(session.createdAt));
    for (const playerId of session.signed) {
      joined.add(playerId);
      if (Number.isFinite(at) && at > (latest.get(playerId) || -Infinity)) latest.set(playerId, at);
    }
  }
  const partial = missingRoster;
  const rows = players.map(player => {
    const createdAt = iso(player.createdAt);
    const hasJoined = !partial && joined.has(player._id);
    return {
      _id: player._id,
      nickName: typeof player.nickName === 'string' ? player.nickName.trim() : '',
      avatarUrl: typeof player.avatarUrl === 'string' ? player.avatarUrl : '',
      createdAt,
      joined: hasJoined,
      latestJoinedAt: hasJoined && latest.has(player._id) ? new Date(latest.get(player._id)).toISOString() : ''
    };
  });
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1
    : a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  return {
    players: rows,
    registeredCount: rows.length,
    joinedCount: partial ? null : rows.filter(row => row.joined).length,
    sessionsScanned: sessions.length,
    partial,
    playersTruncated: false,
    sessionsTruncated: false,
    sessionsWithoutIds: missingRoster
  };
}

async function listRegistrations({ players, sessions, db, limit }) {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 1000) : 50;
  const playerFields = { nickName: true, avatarUrl: true, createdAt: true };
  const sessionFields = { signed: true, createdAt: true };
  let playerResult = { docs: [], truncated: true };
  let sessionResult = { docs: [], truncated: true };
  if (db) {
    [playerResult, sessionResult] = await Promise.all([
      readAll(players, playerFields, db.command),
      readAll(sessions, sessionFields, db.command)
    ]);
  }
  const stats = joinStats(playerResult.docs, sessionResult.docs);
  const partial = playerResult.truncated || sessionResult.truncated || stats.partial;
  return Object.assign(stats, {
    players: stats.players.slice(0, max),
    joinedCount: partial ? null : stats.joinedCount,
    partial,
    playersTruncated: playerResult.truncated,
    sessionsTruncated: sessionResult.truncated,
    truncated: stats.registeredCount > max
  });
}

function listRegistrationsFor(openid, collections) {
  return async data => {
    requireOperator(openid);
    return listRegistrations({
      players: collections.players,
      sessions: collections.sessions,
      db: collections.db,
      limit: data && data.limit
    });
  };
}

module.exports = { listRegistrationsFor, listRegistrations };
