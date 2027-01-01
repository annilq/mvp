const { fail } = require('./helpers');

// 创建者可以清理尚未生成比赛的空球局，包含其他球员的报名记录。
async function deleteSession(collections, data, openid) {
  const id = data && data.sessionId;
  if (typeof id !== 'string' || !id.trim()) fail('SESSION_NOT_FOUND');
  const sessionId = id.trim();
  const found = await collections.sessions.where({ _id: sessionId }).limit(1).get();
  const session = found.data[0];
  if (!session) fail('SESSION_NOT_FOUND');
  if (session.creatorOpenid !== openid) fail('NOT_CREATOR');

  const referencedIds = Array.isArray(session.matchIds) ? session.matchIds.filter(Boolean) : [];
  let related = [];
  if (referencedIds.length) related = referencedIds;
  else {
    const matches = await collections.matches.where({ sessionId }).limit(1).get();
    related = matches.data || [];
  }
  const hasTeams = Object.keys(session.teams || {}).some(key => {
    const members = session.teams[key];
    return Array.isArray(members) && members.length > 0;
  });
  if (referencedIds.length || related.length || hasTeams) fail('SESSION_HAS_MATCHES');

  // 写入时再次校验创建者身份和空球局条件，避免按过期页面状态删除。
  const deleted = await collections.sessions.where({
    _id: sessionId,
    creatorOpenid: openid,
    matchIds: [],
    teams: {}
  }).remove();
  if (!deleted.stats.removed) fail('SESSION_HAS_MATCHES');
  return { sessionId, deleted: true };
}

module.exports = { deleteSession };
