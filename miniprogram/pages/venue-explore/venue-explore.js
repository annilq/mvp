const api = require('../../utils/api');
const privacy = require('../../utils/privacy');

const CENTER_KEY = 'themvpis_venue_center_v1';
const RADIUS_OPTIONS = [
  { label: '5 km', value: 5 },
  { label: '20 km', value: 20 },
  { label: '50 km', value: 50 },
  { label: '100 km', value: 100 }
];

function validCoords(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function formatDistance(km) {
  return km < 1 ? Math.round(km * 1000) + ' m' : (Math.round(km * 10) / 10) + ' km';
}

function decorate(venue) {
  const photoId = venue.photoIds && venue.photoIds[0] ? venue.photoIds[0] : '';
  const card = {
    _id: venue._id,
    name: venue.name || '未命名场馆',
    address: (venue.location && venue.location.address) || '',
    photoId,
    thumbnail: ''
  };
  if (typeof venue.distanceKm === 'number') card.distanceText = formatDistance(venue.distanceKm);
  return card;
}

function readCenter() {
  try {
    const cached = wx.getStorageSync(CENTER_KEY);
    return cached && validCoords(cached.latitude, cached.longitude) ? cached : null;
  } catch (e) {
    return null;
  }
}

function writeCenter(coords) {
  try { wx.setStorageSync(CENTER_KEY, coords); } catch (e) {}
}

function locationFallbackError(raw) {
  const msg = String((raw && (raw.errMsg || raw.message)) || raw || '');
  const denied = /auth deny|denied|authorize|permission|privacy/i.test(msg);
  const err = new Error(denied ? '未获取定位权限，可在地图上选一个位置作为查询中心' : '暂时无法获取定位，可在地图上选一个位置作为查询中心');
  err.isLocationFallback = true;
  return err;
}

Page({
  data: {
    venues: [],
    loading: true,
    error: '',
    truncated: false,
    locationHint: '',
    needsCenter: false,
    latitude: '',
    longitude: '',
    radius: RADIUS_OPTIONS[0].value,
    radiusOptions: RADIUS_OPTIONS,
    radiusIndex: 0
  },

  loadedOnce: false,

  onLoad() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    const cached = readCenter();
    if (cached) {
      this.setData({ latitude: cached.latitude, longitude: cached.longitude });
      this.loadedOnce = true;
      if (privacy.hasAccepted()) this.load();
      return;
    }
    if (privacy.hasAccepted()) this.load();
  },

  onPrivacyAccepted() {
    this.load();
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    // onLoad 之后紧跟的首次 onShow 不再重复定位，只处理回到 tab 时的刷新
    if (this.shownOnce && this.loadedOnce) this.load();
    this.shownOnce = true;
  },

  onPullDownRefresh() {
    this.load(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load(force) {
    this.loadedOnce = true;
    if (!force && validCoords(this.data.latitude, this.data.longitude)) return this.loadVenues();
    return this.locate();
  },

  onRetry() {
    this.load(true);
  },

  locate() {
    this.setData({ loading: true, error: '', locationHint: '', needsCenter: false });
    return this.getLocation()
      .then(coords => this.applyCenter(coords))
      .catch(e => {
        if (e.isLocationFallback) {
          this.setData({ needsCenter: true, locationHint: e.message, loading: false, error: '', venues: [] });
          return undefined;
        }
        this.setData({ loading: false, error: e.message || '加载附近球场失败' });
      });
  },

  applyCenter(coords) {
    writeCenter(coords);
    this.setData({ latitude: coords.latitude, longitude: coords.longitude, needsCenter: false, locationHint: '' });
    return this.loadVenues();
  },

  getLocation() {
    return new Promise((resolve, reject) => {
      wx.getLocation({
        type: 'gcj02',
        success: res => resolve({ latitude: res.latitude, longitude: res.longitude }),
        fail: err => reject(locationFallbackError(err))
      });
    });
  },

  onChooseCenter() {
    wx.chooseLocation({
      success: res => {
        this.applyCenter({ latitude: res.latitude, longitude: res.longitude });
      },
      fail: () => wx.showToast({ title: '未获取定位，可重试', icon: 'none' })
    });
  },

  onRadiusChange(e) {
    const index = Number(e.currentTarget.dataset.index);
    const option = this.data.radiusOptions[index];
    if (!option || option.value === this.data.radius) return;
    this.setData({ radius: option.value, radiusIndex: index }, () => this.loadVenues());
  },

  loadVenues() {
    const loadId = (this._venueLoadId || 0) + 1;
    this._venueLoadId = loadId;
    this.setData({ loading: true, error: '' });
    return api.call('listNearbyVenues', {
      latitude: this.data.latitude,
      longitude: this.data.longitude,
      radius: this.data.radius
    })
      .then(result => this.renderVenues(result, loadId))
      .catch(e => {
        if (this._venueLoadId === loadId) this.setData({ loading: false, error: e.message || '加载球场列表失败' });
      });
  },

  renderVenues(result, loadId) {
    const raw = result.venues || [];
    const cards = raw.map(decorate);
    this.setData({ venues: cards, truncated: !!result.truncated, loading: false, error: '' });
    return api.resolveAvatars(raw.map(v => v.photoIds && v.photoIds[0])).then(map => {
      if (this._venueLoadId !== loadId) return;
      cards.forEach(card => { card.thumbnail = map[card.photoId] || ''; });
      this.setData({ venues: cards });
    });
  },

  onGoSubmit() {
    wx.navigateTo({ url: '/pages/venue-submit/venue-submit' });
  },

  onOpenDetail(e) {
    const venueId = (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '';
    if (!venueId) return;
    wx.navigateTo({ url: '/pages/venue-detail/venue-detail?venueId=' + encodeURIComponent(venueId) });
  }
});
