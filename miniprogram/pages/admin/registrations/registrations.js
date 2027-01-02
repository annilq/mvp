const api = require('../../../utils/api');

const PAGE_SIZE = 50;

function pad(n) { return String(n).padStart(2, '0'); }
function formatDate(value) {
  const raw = value && value.$date ? value.$date : value;
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return '记录时间缺失';
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

Page({
  data: {
    players: [], registeredCount: 0, joinedCount: 0, unjoinedCount: 0,
    partial: false, playersTruncated: false, sessionsTruncated: false, sessionsScanned: 0,
    sessionsWithoutIds: false, truncated: false, visibleLimit: PAGE_SIZE,
    visiblePlayers: [], totalCount: 0, canLoadMore: false, avatarUrls: [],
    filter: 'all', loading: true, loaded: false, error: '', listError: ''
  },

  onLoad() { this.load(); },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load() {
    const loadId = (this._loadId || 0) + 1;
    this._loadId = loadId;
    this.setData({ loading: true, error: '', listError: '' });
    return api.call('listRegistrations', { limit: 1000 }).then(r => {
      if (loadId !== this._loadId) return;
      const partial = !!r.partial;
      const players = (r.players || []).map((p, index) => {
        const name = p.nickName || '微信用户';
        const joined = !partial && !!p.joined;
        let initial = '球';
        if (name !== '微信用户') {
          initial = '球';
          for (let i = 0; i < name.length; i++) {
            const char = Array.from(name.slice(i))[0];
            if (/[\p{L}\p{N}]/u.test(char)) { initial = char.toUpperCase(); break; }
          }
        }
        return {
          _id: p._id || 'player-' + index, name,
          avatarUrl: typeof p.avatarUrl === 'string' ? p.avatarUrl : '',
          initial, joined,
          createdText: formatDate(p.createdAt),
          latestJoinedText: joined && p.latestJoinedAt ? formatDate(p.latestJoinedAt) : ''
        };
      });
      const registeredCount = Number(r.registeredCount) || 0;
      const joinedCount = partial ? null : (Number(r.joinedCount) || 0);
      const state = {
        players, registeredCount, joinedCount, unjoinedCount: partial ? null : Math.max(0, registeredCount - joinedCount),
        partial, playersTruncated: !!r.playersTruncated, sessionsTruncated: !!r.sessionsTruncated,
        sessionsScanned: Number(r.sessionsScanned) || 0, sessionsWithoutIds: !!r.sessionsWithoutIds,
        truncated: !!r.truncated, visibleLimit: PAGE_SIZE, loading: false, loaded: true
      };
      this.setData(state, () => this.refreshVisible());
      this.resolveAvatars(loadId, players);
    }).catch(e => {
      if (loadId !== this._loadId) return;
      this.setData({ loading: false, error: e.message || '暂时无法加载注册球员，请稍后重试' });
    });
  },

  resolveAvatars(loadId, players) {
    const ids = [];
    players.forEach(p => {
      if (p.avatarUrl && ids.indexOf(p.avatarUrl) < 0) ids.push(p.avatarUrl);
    });
    if (!ids.length) return;
    api.resolveAvatars(ids).then(urls => {
      if (loadId !== this._loadId) return;
      const mapped = players.map(p => Object.assign({}, p, { avatarUrl: urls[p.avatarUrl] || p.avatarUrl }));
      this.setData({ players: mapped }, () => this.refreshVisible());
    }).catch(() => {});
  },

  refreshVisible() {
    const { players, filter, visibleLimit: limit, partial, registeredCount, joinedCount } = this.data;
    const matchedCount = filter === 'joined' ? (partial ? 0 : joinedCount)
      : (filter === 'unjoined' ? (partial ? 0 : registeredCount - joinedCount) : players.length);
    const visiblePlayers = players
      .filter(p => filter === 'all' || !partial && (p.joined === (filter === 'joined')))
      .slice(0, limit);
    const avatarUrls = Array.from(new Set(visiblePlayers.filter(p => p.avatarUrl).map(p => p.avatarUrl)));
    this.setData({
      visiblePlayers, avatarUrls, totalCount: matchedCount,
      canLoadMore: filter === 'all' && players.length > visiblePlayers.length
    });
  },

  onFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.filter }, () => this.refreshVisible());
  },

  onLoadMore() {
    if (this.data.loading) return;
    this.setData({ visibleLimit: this.data.visibleLimit + PAGE_SIZE }, () => this.refreshVisible());
  },

  onRetry() { this.load(); },

  onPreviewAvatar(e) {
    const urls = e.currentTarget.dataset.urls || [];
    const current = e.currentTarget.dataset.current || '';
    if (urls.indexOf(current) < 0) return;
    wx.previewImage({ urls, current });
  }
});
