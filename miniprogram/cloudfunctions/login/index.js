const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { error: 'NO_OPENID' };

  const db = cloud.database();
  const col = db.collection('players');
  const found = await col.where({ openid: OPENID }).get();
  if (found.data.length) return { openid: OPENID, player: found.data[0] };

  const player = {
    openid: OPENID,
    nickName: '',
    avatarUrl: '',
    createdAt: new Date()
  };
  const added = await col.add({ data: player });
  return { openid: OPENID, player: Object.assign({ _id: added._id }, player) };
};
