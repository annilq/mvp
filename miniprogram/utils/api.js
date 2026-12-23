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

function resolveAvatar(url) {
  if (!url || url.indexOf('cloud://') !== 0) return Promise.resolve(url || '');
  return wx.cloud.getTempFileURL({ fileList: [url] })
    .then(r => (r.fileList && r.fileList[0] && r.fileList[0].tempFileURL) || url)
    .catch(() => url);
}

module.exports = { call, label, resolveAvatar };
