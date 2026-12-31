const privacy = require('./utils/privacy');

// 球员数据形状：{ _id, openid, nickName, avatarUrl, createdAt }
// 球局、比赛后续按 GLOSSARY.md 与 ADR 落地。
App({
  globalData: {
    openid: null,
    player: null
  },

  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({ traceUser: true });
      privacy.guardCloudCalls(wx.cloud);
    }
  }
});
