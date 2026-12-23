function call(action, data) {
  return wx.cloud.callFunction({ name: 'api', data: { action, data: data || {} } })
    .then(res => {
      const r = res.result || {};
      if (!r.ok) throw new Error(r.error || 'REQUEST_FAILED');
      return r;
    });
}

function label(playerId, playerMap) {
  const p = playerMap && playerMap[playerId];
  if (p && p.nickName) return p.nickName;
  return '球员' + String(playerId || '').slice(-4);
}

module.exports = { call, label };
