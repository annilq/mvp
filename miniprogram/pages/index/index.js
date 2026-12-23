Page({
  data: { openid: '', error: '' },

  onLoad() {
    this.login();
  },

  login() {
    wx.cloud.callFunction({ name: 'login' })
      .then(res => {
        const openid = res.result && res.result.openid;
        if (res.result && res.result.error) {
          this.setData({ openid: openid || '', error: res.result.error });
          return;
        }
        if (!openid) {
          this.setData({ error: '云函数未返回 openid，请先开通云开发并部署 login 云函数。' });
          return;
        }
        getApp().globalData.openid = openid;
        this.setData({ openid });
      })
      .catch(err => {
        console.error('login callFunction failed', JSON.stringify(err));
        this.setData({ error: '云函数调用失败，请检查云开发环境与部署。' });
      });
  }
});
