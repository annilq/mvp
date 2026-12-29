const api = require('../../utils/api');
const view = require('../../utils/venue-view');

const DETAIL_COUNT_LIMIT = 20;

Page({
  data: {
    date: '',
    venues: [],
    loading: true,
    error: '',
    authRequired: false,
    truncated: false
  },

  onLoad() {
    this.setData({ date: view.todayDate() }, () => this.load());
  },

  onPullDownRefresh() {
    if (!this.isAuthenticated() || !this.data.date) { wx.stopPullDownRefresh(); return; }
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  isAuthenticated() {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.openid);
  },

  onDateChange(e) {
    const date = e.detail && e.detail.value;
    if (date && date !== this.data.date) this.setData({ date }, () => this.load());
  },

  login() {
    return wx.cloud.callFunction({ name: 'login' }).then(res => {
      const r = res.result || {};
      if (!r.openid) throw new Error('获取身份失败，请稍后重试');
      const app = getApp();
      if (app && app.globalData) app.globalData.openid = r.openid;
      this.setData({ authRequired: false });
      return this.load();
    }).catch(e => {
      this.setData({ loading: false, error: e.message || '登录失败，请稍后重试' });
    });
  },

  load() {
    if (!this.isAuthenticated()) {
      this.setData({ loading: false, authRequired: true, error: '请先登录后再查看场馆列表' });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '', authRequired: false });
    return api.call('listVenues', { date: this.data.date }).then(r => {
      const docs = (r.venues || []).filter(v => v && v.status === 'active');
      const fileIds = [];
      docs.forEach(v => (Array.isArray(v.photoIds) ? v.photoIds : []).forEach(id => {
        if (typeof id === 'string' && id.indexOf('cloud://') === 0 && fileIds.indexOf(id) < 0) fileIds.push(id);
      }));
      return api.resolveAvatars(fileIds).then(urlMap => {
        const cards = docs.map(v => view.buildVenueCard(v, urlMap));
        const missing = cards.map((card, i) => ({ card, doc: docs[i] }))
          .filter(x => x.card.activeCourtCount === null)
          .slice(0, DETAIL_COUNT_LIMIT);
        return Promise.all(missing.map(({ card, doc }) =>
          api.call('getVenueDetail', { venueId: doc._id, date: this.data.date })
            .then(d => {
              card.activeCourtCount = view.activeCourtCount(d.venue, d.courts);
              card.activeCourtCountText = card.activeCourtCount === null
                ? '' : '已启用 ' + card.activeCourtCount + ' 个场地';
              if (Array.isArray(d.slots) && d.slots.length) {
                card.openSlotCount = d.slots.filter(s => s && s.status === 'open').length;
                card.openSlotCountText = '当日可约 ' + card.openSlotCount + ' 个时段';
              }
              return card;
            })
            .catch(() => card)
        )).then(() => {
          this.setData({ venues: cards, truncated: !!r.truncated, loading: false, error: '' });
        });
      });
    }).catch(e => {
      this.setData({ loading: false, error: e.message });
    });
  },

  onOpenDetail(e) {
    const { id, date } = e.currentTarget.dataset;
    wx.navigateTo({ url: '/pages/venue-detail/venue-detail?id=' + id + '&date=' + (date || this.data.date) });
  }
});
