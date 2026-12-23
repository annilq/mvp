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

const avatarCache = Object.create(null);

// 批量解析 cloud:// fileID，合并为一次（或按 50 条分批）getTempFileURL 调用
function resolveAvatars(urls) {
  const list = (urls || []).filter(u => typeof u === 'string' && u.length);
  const pending = [];
  const result = Object.create(null);
  list.forEach(u => {
    if (u.indexOf('cloud://') !== 0 || avatarCache[u]) {
      result[u] = avatarCache[u] || u;
      return;
    }
    if (result[u] === undefined) {
      result[u] = u; // 默认原样返回，失败时也能渲染
      pending.push(u);
    }
  });
  if (!pending.length) return Promise.resolve(result);

  const batches = [];
  for (let i = 0; i < pending.length; i += 50) batches.push(pending.slice(i, i + 50));
  return Promise.all(batches.map(batch => wx.cloud.getTempFileURL({ fileList: batch })
    .then(r => {
      (r.fileList || []).forEach(f => {
        const url = f.tempFileURL || f.fileID;
        avatarCache[f.fileID] = url;
        result[f.fileID] = url;
      });
    })
    .catch(() => {}))).then(() => result);
}

function resolveAvatar(url) {
  if (!url) return Promise.resolve('');
  return resolveAvatars([url]).then(map => map[url] || url);
}

module.exports = { call, label, resolveAvatar, resolveAvatars };
