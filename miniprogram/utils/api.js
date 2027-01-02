function errorCode(raw) {
  const msg = String(raw || 'REQUEST_FAILED');
  if (/UNKNOWN_ACTION/i.test(msg)) return 'UNKNOWN_ACTION';
  if (/PLAYER_NOT_FOUND/i.test(msg)) return 'PLAYER_NOT_FOUND';
  if (/SESSION_NOT_FOUND/.test(msg)) return 'NOT_FOUND';
  if (/SESSION_HAS_MATCHES/.test(msg)) return 'SESSION_HAS_MATCHES';
  if (/does not exist|NO_MATCH/i.test(msg)) return 'NOT_FOUND';
  if (/DUPLICATE_VENUE/i.test(msg)) return 'DUPLICATE_VENUE';
  return 'REQUEST_FAILED';
}

function call(action, data) {
  return wx.cloud.callFunction({ name: 'api', data: { action, data: data || {} } })
    .then(res => {
      const r = res.result || {};
      if (!r.ok) {
        const err = new Error(friendlyError(r.error));
        err.code = errorCode(r.error);
        if (r.duplicates) err.duplicates = r.duplicates;
        if (r.truncated) err.truncated = r.truncated;
        throw err;
      }
      return r;
    });
}

function login() {
  return call('login').catch(e => {
    if (e.code !== 'UNKNOWN_ACTION') throw e;
    return wx.cloud.callFunction({ name: 'login' }).then(res => res.result || {});
  });
}

function friendlyError(raw) {
  const msg = String(raw || 'REQUEST_FAILED');
  const rules = [
    [/PLAYER_NOT_FOUND/i, '未找到球员档案，请重新进入首页'],
    [/SESSION_HAS_MATCHES/i, '已有比赛记录，不能删除这个球局'],
    [/SESSION_NOT_FOUND/i, '该球局已不存在或已被删除'],
    [/does not exist|NO_MATCH/i, '该球局或比赛已不存在'],
    [/NETWORK|TIMEOUT|timeout|网络/i, '网络不稳定，请稍后重试'],
    [/NOT_CREATOR/i, '只有球局创建者可以执行此操作'],
    [/CREATOR_CANNOT_LEAVE/i, '创建者不能退出自己创建的球局'],
    [/BAD_TIME/i, '时间格式不对，请重新选择日期和时间'],
    [/BAD_LOCATION/i, '位置信息不正确，请重新选择或填写'],
    [/BAD_CONTENT/i, '请填写反馈内容'],
    [/TOO_MANY_ATTACHMENTS/i, '最多上传 3 张图片'],
    [/BAD_ATTACHMENT/i, '图片上传失败，请重新选择'],
    [/BAD_WECHAT_ID/i, '微信号不能超过 40 个字'],
    [/NOT_OPERATOR/i, '只有运营人员可以执行此操作'],
    [/UPLOAD_FAILED|STORAGE_PERMISSION_DENIED|uploadFile/i, '图片上传失败，请稍后重试'],
    [/NOT_YOUR_TURN/i, '还没轮到你的队伍挑人'],
    [/TEAM_FULL/i, '这支队伍已满员'],
    [/DRAW_NOT_ALLOWED/i, '两队不能打平，请继续记分后再结束'],
    [/BAD_TARGET/i, '不能给自己评分或加标签'],
    [/BAD_SCORE/i, '评分需在 1 到 5 星之间，且以 0.5 为一档'],
    [/NO_ACTIVE_PARTICIPATION/i, '该球员已退出本场，请先归队'],
    [/INSUFFICIENT_POINTS/i, '没有可扣减的对应得分，请按实际命中的分值撤销'],
    [/NO_FOUL/i, '该球员没有犯规可减'],
    [/SCORE_CONFLICT|PARTICIPATION_CONFLICT/i, '记分状态已变化，请刷新后重试'],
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
    [/REQUEST_FAILED/i, '请求未完成，请稍后重试'],
    [/BAD_ANNOUNCEMENT/i, '公告标题或正文超出长度限制'],
    [/ANNOUNCEMENT_NOT_FOUND/i, '公告不存在或已下架'],
    [/ALREADY_APPLIED(?!_SLOT)/i, '已提交入驻申请或已是场地运营者'],
    [/BAD_CONTACT/i, '请填写联系人以及电话或微信号'],
    [/BAD_PHONE/i, '请填写 11 位联系电话'],
    [/REJECT_REASON_REQUIRED/i, '请填写拒绝原因'],
    [/ROLE_NOT_FOUND/i, '未找到该场地运营者申请或角色'],
    [/ROLE_NOT_PENDING/i, '该申请已处理，请刷新后重试'],
    [/BAD_VENUE_IDS/i, '请选择要授权的场馆'],
    [/NOT_VENUE_OPERATOR/i, '只能管理自己负责的场馆'],
    [/VENUE_NOT_FOUND/i, '场馆不存在或已下线'],
    [/COURT_NOT_FOUND/i, '场地不存在或已停用'],
    [/VENUE_NOT_APPROVED/i, '场馆尚未通过审核'],
    [/BAD_VENUE_NAME/i, '场馆名称需在 1 到 40 字之间'],
    [/BAD_COURT_CODE/i, '场地编号格式不正确'],
    [/DUPLICATE_COURT_CODE/i, '同一场馆内场地编号不能重复'],
    [/DUPLICATE_VENUE/i, '该场馆可能已被添加，请核对已有场馆'],
    [/VENUE_NOT_CLAIMABLE/i, '该场馆不可认领'],
    [/COURT_NUMBER_LOCKED/i, '该场地已有预约，暂不能调整编号，请先处理预约'],
    [/COURT_HAS_RESERVATIONS/i, '该场地已有预约，不能删除'],
    [/BAD_PHOTO/i, '请上传 1 到 5 张场馆照片'],
    [/BAD_OPEN_RULES/i, '运营时间格式不正确'],
    [/BAD_DATE/i, '日期格式不正确'],
    [/BAD_HOURS/i, '请选择同一场地的连续 1 小时时段'],
    [/SLOT_TAKEN/i, '该时段已被占用，请拒绝此申请或联系申请人'],
    [/SLOT_CLOSED/i, '该时段未开放或已闭馆'],
    [/SLOT_PAST/i, '该时段已过期'],
    [/RESERVATION_NOT_FOUND/i, '预约申请不存在'],
    [/RESERVATION_PAST/i, '时段已开始，不能取消'],
    [/ALREADY_APPLIED_SLOT/i, '你已申请过该时段，请等待场地确认'],
    [/TOO_MANY_COURTS/i, '每个场馆最多添加 20 个场地'],
    [/TOO_MANY_PHOTOS/i, '最多上传 5 张场馆照片'],
    [/BAD_ENTRANCE_NOTE/i, '请填写入口视角说明（不超过 200 字）'],
    [/BAD_COURT_LABEL_STYLE/i, '请选择场地编号风格'],
    [/BAD_COURT_NAME/i, '场地名称不能超过 20 字'],
    [/BAD_PHYSICAL_LABEL/i, '实际场地编号不能超过 30 字'],
    [/BAD_VENUE_DETAIL/i, '场馆资料超出长度限制'],
    [/BAD_REVIEW_ACTION/i, '审核操作不正确'],
    [/VENUE_NOT_RESUBMITTABLE/i, '当前场馆状态不能重提或审核'],
    [/VENUE_OPERATOR_NOT_ACTIVE/i, '仅可转交给已授权的场地运营者'],
    [/BAD_OPERATOR_OPENID/i, '请选择接手场馆的场地运营者'],
    [/BAD_VENUE_STATUS/i, '场馆状态不正确'],
    [/BAD_COURT_TYPE/i, '请选择全场或半场'],
    [/BAD_COURT_STATUS/i, '场地状态不正确'],
    [/BAD_ENTRANCE_ORDER|BAD_ORDERS/i, '入口视角顺序不正确，请重新调整'],
    [/BAD_COURT_DETAIL/i, '场地资料超出长度限制'],
    [/BAD_IS_PAID/i, '请选择是否收费'],
    [/BLOCK_REASON_REQUIRED/i, '请填写锁场原因'],
    [/BAD_BLOCK_REASON/i, '锁场原因不能超过 200 字'],
    [/BAD_HOUR\b/i, '请选择正确的开始小时'],
    [/SLOT_NOT_FOUND/i, '时段不存在，请刷新后重试'],
    [/SLOT_NOT_OPEN/i, '该时段不可锁场，请刷新后重试'],
    [/SLOT_NOT_BLOCKED/i, '该时段未锁场或由他人锁场，不能解锁'],
    [/BAD_ORGANIZER_NAME/i, '请填写组织者姓名（不超过 30 字）'],
    [/BAD_NOTE/i, '备注不能超过 300 字'],
    [/BAD_REJECT_REASON/i, '拒绝原因不能超过 300 字'],
    [/RESERVATION_NOT_APPLIED/i, '该申请已处理，请刷新后重试'],
    [/BAD_SCOPE/i, '预约列表范围不正确'],
    [/RESERVATION_NOT_OWNER/i, '只能撤回或取消自己的预约，或由场馆运营者取消'],
    [/BAD_CANCEL_REASON/i, '取消原因不能超过 300 字']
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
const avatarPending = Object.create(null);
const avatarGenerations = Object.create(null);

function cacheAvatar(fileID, tempFileURL) {
  avatarCache[fileID] = tempFileURL;
}

function cachedAvatar(fileID) {
  return avatarCache[fileID] || '';
}

function clearAvatarCache() {
  [avatarCache, avatarPending, avatarGenerations].forEach(store => {
    Object.keys(store).forEach(key => { delete store[key]; });
  });
}

// 只为没有缓存的 fileID 获取临时链接，相同文件的并发请求只解析一次。
function resolveAvatars(urls) {
  const result = Object.create(null);
  const missing = new Set();
  (urls || []).forEach(u => {
    if (typeof u !== 'string' || u.indexOf('cloud://') !== 0) {
      if (u) result[u] = u;
    } else if (avatarCache[u]) {
      result[u] = avatarCache[u];
    } else {
      missing.add(u);
    }
  });
  if (!missing.size) return Promise.resolve(result);
  const list = Array.from(missing);
  const batches = [];
  for (let i = 0; i < list.length; i += 50) batches.push(list.slice(i, i + 50));
  const generation = Object.assign({}, avatarGenerations);
  return Promise.all(batches.map(batch => wx.cloud.getTempFileURL({ fileList: batch })
    .then(r => {
      const files = r && r.fileList || [];
      batch.forEach(id => {
        const file = files.find(item => item && item.fileID === id);
        const url = file && file.status === 0 && file.tempFileURL;
        if (url && generation[id] === avatarGenerations[id] && !avatarCache[id]) {
          cacheAvatar(id, url);
          result[id] = url;
        }
      });
    }).catch(() => {}))).then(() => result);
}

function avatarUrl(fileID) {
  if (!fileID) return Promise.resolve('');
  if (fileID.indexOf('cloud://') !== 0) return Promise.resolve(fileID);
  if (avatarCache[fileID]) return Promise.resolve(avatarCache[fileID]);
  return resolveAvatars([fileID]).then(urls => urls[fileID] || '');
}

function resolveAvatar(url) {
  if (!url) return Promise.resolve('');
  return avatarUrl(url);
}

const MAX_FEEDBACK_IMAGES = 3;
const FEEDBACK_UPLOAD_PREFIX = 'avatars/feedback/';

function submitFeedback(input) {
  const data = input || {};
  const content = typeof data.content === 'string' ? data.content.trim() : '';
  if (!content || content.length > 1000) throw new Error(friendlyError('BAD_CONTENT'));
  const wechatId = typeof data.wechatId === 'string' ? data.wechatId.trim() : '';
  if (wechatId.length > 40) throw new Error(friendlyError('BAD_WECHAT_ID'));
  const imagePaths = Array.isArray(data.imagePaths) ? data.imagePaths : [];
  if (imagePaths.length > MAX_FEEDBACK_IMAGES) throw new Error(friendlyError('TOO_MANY_ATTACHMENTS'));

  const attachment = [];
  return imagePaths.reduce((chain, path, i) => chain.then(() => {
    const ext = (String(path).split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '') || 'png';
    const cloudPath = FEEDBACK_UPLOAD_PREFIX + (getApp().globalData.openid || 'unknown')
      + '-' + Date.now() + '-' + i + '.' + ext;
    return wx.cloud.uploadFile({ cloudPath, filePath: path })
      .then(r => { attachment.push(r.fileID); })
      .catch(() => { throw new Error(friendlyError('UPLOAD_FAILED')); });
  }), Promise.resolve())
    .then(() => call('submitFeedback', { content, wechatId, attachment }))
    .then(res => ({ feedbackId: res.feedbackId }))
    .catch(e => {
      if (attachment.length) wx.cloud.deleteFile({ fileList: attachment }).catch(() => {});
      throw e;
    });
}

module.exports = {
  call, login, label, resolveAvatar, resolveAvatars, errorCode, friendlyError, submitFeedback,
  cacheAvatar, cachedAvatar, clearAvatarCache, avatarUrl
};
