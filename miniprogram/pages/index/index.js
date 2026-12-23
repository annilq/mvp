const api = require('../../utils/api');

Page({
  data: {
    openid: '', error: '', assignMode: 'captain', teamCount: 4, sessions: []
  },

  onLoad() { this.login(); },
  onShow() { if (this.data.openid) this.loadSessions(); },

  login() {
    wx.cloud.callFunction({ name: 'login' })
      .then(res => {
        const openid = res.result && res.result.openid;
        if (!openid) { this.setData({ error: '获取身份失败' }); return; }
        getApp().globalData.openid = openid;
        this.setData({ openid }, () => this.loadSessions());
      })
      .catch(() => this.setData({ error: '云函数调用失败，请检查云开发环境' }));
  },

  loadSessions() {
    api.call('listSessions')
      .then(r => {
        const sessions = (r.sessions || []).map(s => Object.assign({}, s, {
          createdAtText: new Date(s.createdAt.$date || s.createdAt).toLocaleString('zh-CN')
        }));
        this.setData({ sessions });
      })
      .catch(e => this.setData({ error: e.message }));
  },

  onMode(e) { this.setData({ assignMode: e.currentTarget.dataset.mode }); },
  onCount(e) { this.setData({ teamCount: Number(e.currentTarget.dataset.count) }); },

  onCreate() {
    wx.showLoading({ title: '创建中' });
    api.call('createSession', { assignMode: this.data.assignMode, teamCount: this.data.teamCount })
      .then(r => {
        wx.hideLoading();
        wx.navigateTo({ url: '/pages/session/session?id=' + r.session._id });
      })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onOpenSession(e) {
    wx.navigateTo({ url: '/pages/session/session?id=' + e.currentTarget.dataset.id });
  }
});
