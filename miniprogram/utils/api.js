function call(action, data) {
  return wx.cloud.callFunction({ name: 'api', data: { action, data: data || {} } })
    .then(res => {
      const r = res.result || {};
      if (!r.ok) throw new Error(friendlyError(r.error));
      return r;
    });
}

function friendlyError(raw) {
  const msg = String(raw || 'REQUEST_FAILED');
  const rules = [
    [/does not exist|NO_MATCH|PLAYER_NOT_FOUND/i, '找不到这位球员，可能已退出或被删除'],
    [/NETWORK|TIMEOUT|timeout|网络/i, '网络不稳定，请稍后重试'],
    [/NOT_CREATOR/i, '只有球局创建者可以执行此操作'],
    [/BAD_TIME/i, '时间格式不对，请重新选择日期和时间'],
    [/BAD_LOCATION/i, '地点不能超过 40 个字'],
    [/NOT_YOUR_TURN/i, '还没轮到你的队伍挑人'],
    [/TEAM_FULL/i, '这支队伍已满员'],
    [/DRAW_NOT_ALLOWED/i, '两队不能打平，请继续记分后再结束'],
    [/BAD_TARGET/i, '不能给自己评分或加标签'],
    [/BAD_SCORE/i, '评分需在 1 到 5 星之间，且以 0.5 为一档'],
    [/NO_ACTIVE_PARTICIPATION/i, '该球员已退出本场，请先归队'],
    [/MATCH_ENDED/i, '本场比赛已结束，名单与分数已定格'],
    [/CAPTAINS_FULL|CAPTAINS_NOT_FULL/i, '队长人数不符，请先调整队长'],
    [/NOT_CAPTAIN/i, '只有本队队长可以挑人'],
    [/NOT_IN_PENDING/i, '该球员不在待选名单中'],
    [/SETUP_LOCKED/i, '已开始分队或生成比赛，不能再修改分队方式和每队人数'],
    [/BAD_ASSIGN_MODE/i, '分队方式只能是队长选人或自选队伍'],
    [/BAD_TEAM_SIZE/i, '每队人数需在 2 到 6 人之间'],
    [/SCHEDULE_LOCKED/i, '已有比赛开始或结束，不能重新生成赛程，请追加新队伍比赛'],
    [/NO_NEW_TEAMS/i, '没有待加入赛程的新队伍'],
    [/KNOCKOUT_LOCKED/i, '淘汰赛已开始，不能再追加新队伍'],
    [/NOT_KNOCKOUT_FORMAT/i, '当前是单循环赛制，请在生成比赛时选择「两半区+淘汰赛」'],
    [/GROUP_NOT_FINISHED/i, '小组赛还没全部结束，不能生成淘汰赛'],
    [/KNOCKOUT_NOT_FINISHED/i, '本轮淘汰赛还没全部结束，不能生成下一轮'],
    [/CHAMPION_READY/i, '冠军已经产生，无需再生成比赛'],
    [/TOO_FEW_TEAMS/i, '至少需要 4 支队伍才能分半区'],
    [/NOT_ENOUGH_PLAYERS/i, '待选人数不足，无法按每队人数建队'],
    [/BAD_TEAM/i, '队伍不存在或两队相同'],
    [/SESSION_NOT_ENDED/i, '还有比赛没结束，全部结束后才能生成球局总结'],
    [/REQUEST_FAILED/i, '请求未完成，请稍后重试']
  ];
  for (const [re, text] of rules) if (re.test(msg)) return text;
  return '操作未完成，请稍后重试';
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
