const api = require('../../utils/api');
const meta = require('../../utils/session-meta');

const PAGE_SIZE = 20;
const MAX_SESSIONS = 1000;

function formatSession(s) {
  return Object.assign({}, s, {
    timeText: meta.formatTimeShort(s.time),
    locationText: meta.normalizeLocation(s.location)
  });
}

Page({
  data: {
    sessions: [], page: 1, pageSize: PAGE_SIZE, total: 0,
    hasMore: false, loading: true, error: ''
  },

  allSessions: [],

  onLoad() { this.load(); },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRetry() {
    this.setData({ error: '', loading: true }, () => this.load());
  },

  load() {
    return api.call('listMySessions', { limit: MAX_SESSIONS }).then(r => {
      this.allSessions = (r.sessions || []).map(formatSession);
      this.setData({ error: '', loading: false });
      this.render(1);
    }).catch(e => this.setData({ loading: false, error: e.message }));
  },

  render(page) {
    const end = Math.min(page * this.data.pageSize, this.allSessions.length);
    this.setData({
      sessions: this.allSessions.slice(0, end),
      page,
      total: this.allSessions.length,
      hasMore: end < this.allSessions.length
    });
  },

  onLoadMore() {
    if (!this.data.hasMore) return;
    this.render(this.data.page + 1);
  },

  onReachBottom() {
    if (!this.data.loading && !this.data.error) this.onLoadMore();
  },

  onOpenSession(e) {
    wx.navigateTo({ url: '/pages/session/session?id=' + e.currentTarget.dataset.id });
  }
});
