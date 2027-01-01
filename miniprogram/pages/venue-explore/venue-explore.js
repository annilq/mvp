const api = require('../../utils/api');
const privacy = require('../../utils/privacy');

const CENTER_KEY = 'themvpis_venue_center_v1';
// 附近的场馆在地图上展示全部已上线且带坐标的场馆，默认取较宽视野，便于一屏看到多个场馆
const NEARBY_RADIUS_KM = 50;
const DEFAULT_MAP_SCALE = 11;
const MARKER_ICON = '/assets/icon-location.png';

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
  const location = venue.location || {};
  const card = {
    _id: venue._id,
    name: venue.name || '未命名场馆',
    address: location.address || '',
    photoId,
    thumbnail: ''
  };
  if (typeof venue.distanceKm === 'number') card.distanceText = formatDistance(venue.distanceKm);
  return card;
}

// 每次返回新数组，避免把 setData 之前持有的旧卡片对象缓存下来
function applyThumbnails(cards, map) {
  const urls = map || {};
  return (cards || []).map(card => {
    const next = Object.assign({}, card);
    const url = card && card.photoId ? urls[card.photoId] : '';
    next.thumbnail = url || card.thumbnail || '';
    return next;
  });
}

// 列表渲染完成后异步补齐缩略图；同一列表连续加载时只有最后一次有效
function fillThumbnails(page, loadKey, listKey, filteredKey, cards, raw) {
  const loadId = page[loadKey];
  return api.resolveAvatars(raw.map(v => v.photoIds && v.photoIds[0])).then(map => {
    if (page[loadKey] !== loadId) return;
    const withThumbs = applyThumbnails(cards, map);
    page.setData({
      [listKey]: withThumbs,
      [filteredKey]: page.filterVenues(withThumbs, page.data.keyword)
    });
  }).catch(() => {});
}

// 地图 marker 需要数字坐标；无坐标的场馆不在地图上标注，但仍会出现在列表中
function toMarker(venue, id) {
  const location = venue && venue.location;
  if (!location || !validCoords(location.latitude, location.longitude)) return null;
  const name = (venue && venue.name) || '未命名场馆';
  return {
    id,
    latitude: location.latitude,
    longitude: location.longitude,
    iconPath: MARKER_ICON,
    width: 32,
    height: 32,
    callout: {
      content: name,
      color: '#1b2733',
      fontSize: 12,
      padding: 6,
      borderRadius: 8,
      bgColor: '#ffffff',
      display: 'ALWAYS',
      textAlign: 'left'
    }
  };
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

function isDenied(raw) {
  const msg = String((raw && (raw.errMsg || raw.message)) || raw || '');
  return /auth deny|auth denied|denied|authorize|permission|privacy/i.test(msg);
}

Page({
  data: {
    tab: 'nearby',
    keyword: '',
    nearbyVenues: [],
    allVenues: [],
    filteredNearby: [],
    filteredAll: [],
    markers: [],
    markerVenueIds: [],
    includePoints: [],
    mapLatitude: '',
    mapLongitude: '',
    mapScale: DEFAULT_MAP_SCALE,
    showLocation: false,
    locationStatus: '',
    nearbyLoading: false,
    nearbyError: '',
    allLoading: false,
    allError: '',
    loading: false,
    error: '',
    nearbyTruncated: false,
    allTruncated: false,
    truncated: false
  },

  onLoad() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    if (privacy.hasAccepted()) this.load();
  },

  onPrivacyAccepted() {
    this.load();
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    // onLoad 之后紧跟的首次 onShow 不重复请求，只处理回到 tab 时的刷新
    if (this.shownOnce && privacy.hasAccepted()) this.load(true);
    this.shownOnce = true;
  },

  onPullDownRefresh() {
    this.load(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  // 两个 tab 的数据都加载；只有附近的场馆在刷新时才重新定位，全部场馆不依赖定位
  load(force) {
    // 附近与全部并行请求，列表快速出现；缩略图由各列表独立解析
    return Promise.all([this.loadNearby(force), this.loadAll(force === true)]);
  },

  onRetry() {
    if (this.data.tab === 'all') return this.loadAll(true);
    return this.loadNearby(true);
  },

  loadNearby(refreshCenter) {
    if (!refreshCenter && validCoords(this.data.mapLatitude, this.data.mapLongitude)) {
      return this.fetchNearby();
    }
    const cached = readCenter();
    if (cached) {
      this.setData({ mapLatitude: cached.latitude, mapLongitude: cached.longitude, showLocation: false });
      return this.fetchNearby();
    }
    return this.locateAndLoad();
  },

  locateAndLoad() {
    this.setData({ nearbyLoading: true, nearbyError: '', error: '' });
    this.syncFlags();
    return this.getLocation().then(
      coords => this.applyCenter(coords, true),
      err => this.applyLocationFailure(err)
    );
  },

  getLocation() {
    return new Promise((resolve, reject) => {
      wx.getLocation({
        type: 'gcj02',
        success: res => resolve({ latitude: res.latitude, longitude: res.longitude }),
        fail: err => reject(err)
      });
    });
  },

  applyLocationFailure(err) {
    const denied = isDenied(err);
    const locationStatus = denied ? 'denied' : 'failed';
    this.setData({
      nearbyLoading: false,
      nearbyError: '',
      locationStatus,
      mapLatitude: '',
      mapLongitude: '',
      nearbyVenues: [],
      filteredNearby: [],
      markers: [],
      markerVenueIds: [],
      includePoints: [],
      nearbyTruncated: false
    });
    this.syncFlags();
    return undefined;
  },

  applyCenter(coords, fromDevice) {
    const latitude = coords.latitude;
    const longitude = coords.longitude;
    writeCenter(coords);
    this.setData({ mapLatitude: latitude, mapLongitude: longitude,
      showLocation: !!fromDevice || this.data.showLocation });
    return this.fetchNearby();
  },

  onChooseCenter() {
    if (this._choosingCenter) return;
    this._choosingCenter = true;
    wx.chooseLocation({
      success: res => {
        if (validCoords(res.latitude, res.longitude)) {
          this.applyCenter({ latitude: res.latitude, longitude: res.longitude }, false);
        } else {
          wx.showToast({ title: '未获取到有效位置，可重试', icon: 'none' });
        }
      },
      fail: () => wx.showToast({ title: '未获取定位，可重试', icon: 'none' }),
      complete: () => { this._choosingCenter = false; }
    });
  },

  fetchNearby() {
    const lat = this.data.mapLatitude;
    const lng = this.data.mapLongitude;
    if (!validCoords(lat, lng)) return Promise.resolve();
    const loadId = (this._nearbyLoadId || 0) + 1;
    this._nearbyLoadId = loadId;
    this.setData({ nearbyLoading: true, nearbyError: '', error: '' });
    this.syncFlags();
    return api.call('listNearbyVenues', { latitude: lat, longitude: lng, radius: NEARBY_RADIUS_KM })
      .then(result => {
        if (this._nearbyLoadId !== loadId) return;
        return this.renderNearby(result, loadId);
      })
      .catch(e => {
        if (this._nearbyLoadId !== loadId) return;
        this.setData({ nearbyLoading: false, nearbyError: e.message || '加载附近场馆失败' });
        this.syncFlags();
      });
  },

  renderNearby(result, loadId) {
    const raw = result.venues || [];
    const cards = raw.map(decorate);
    const markers = [];
    const markerVenueIds = [];
    raw.forEach((venue, index) => {
      if (!venue || !venue._id) return;
      const marker = toMarker(venue, markers.length + 1);
      if (!marker) return;
      markers.push(marker);
      markerVenueIds.push(venue._id);
      if (cards[index]) cards[index]._markerId = marker.id;
    });
    const points = markers.map(item => ({ latitude: item.latitude, longitude: item.longitude }));
    // 先渲染列表与 marker 名称，再异步解析缩略图，弱网下也尽快看到地图
    this.setData({
      nearbyVenues: cards,
      filteredNearby: this.filterVenues(cards, this.data.keyword),
      markers,
      markerVenueIds,
      includePoints: points.slice(0, 30),
      nearbyTruncated: !!result.truncated,
      nearbyLoading: false,
      nearbyError: '',
      locationStatus: 'located'
    });
    this.syncFlags();
    return fillThumbnails(this, '_nearbyLoadId', 'nearbyVenues', 'filteredNearby', cards, raw);
  },

  loadAll(force) {
    if (!force && this._allLoaded) return Promise.resolve();
    const loadId = (this._allLoadId || 0) + 1;
    this._allLoadId = loadId;
    this.setData({ allLoading: true, allError: '' });
    this.syncFlags();
    return api.call('listVenues')
      .then(result => {
        if (this._allLoadId !== loadId) return;
        return this.renderAll(result, loadId);
      })
      .catch(e => {
        if (this._allLoadId !== loadId) return;
        this.setData({ allLoading: false, allError: e.message || '加载场馆列表失败' });
        this.syncFlags();
      });
  },

  renderAll(result, loadId) {
    const raw = result.venues || [];
    const cards = raw.map(decorate);
    this.setData({
      allVenues: cards,
      filteredAll: this.filterVenues(cards, this.data.keyword),
      allTruncated: !!result.truncated,
      allLoading: false,
      allError: ''
    });
    this._allLoaded = true;
    this.syncFlags();
    return fillThumbnails(this, '_allLoadId', 'allVenues', 'filteredAll', cards, raw);
  },

  syncFlags() {
    const loading = this.data.tab === 'all' ? this.data.allLoading : this.data.nearbyLoading;
    const error = this.data.tab === 'all' ? this.data.allError : this.data.nearbyError;
    const truncated = this.data.tab === 'all' ? this.data.allTruncated : this.data.nearbyTruncated;
    this.setData({ loading, error, truncated });
  },

  filterVenues(venues, keyword) {
    const key = String(keyword || '').trim().toLowerCase();
    if (!key) return venues;
    return venues.filter(v => String(v.name || '').toLowerCase().indexOf(key) >= 0);
  },

  applyKeyword(keyword) {
    this.setData({
      keyword,
      filteredNearby: this.filterVenues(this.data.nearbyVenues, keyword),
      filteredAll: this.filterVenues(this.data.allVenues, keyword)
    });
  },

  onKeywordInput(e) {
    this.applyKeyword((e && e.detail && e.detail.value) || '');
  },

  onKeywordConfirm(e) {
    this.applyKeyword((e && e.detail && e.detail.value) || this.data.keyword);
  },

  onClearKeyword() {
    this.applyKeyword('');
  },

  onTabChange(e) {
    const tab = e.currentTarget.dataset.tab === 'all' ? 'all' : 'nearby';
    if (tab === this.data.tab) return;
    this.setData({ tab });
    this.syncFlags();
  },

  onMarkerTap(e) {
    const markerId = Number(e && e.detail && e.detail.markerId);
    if (!markerId) return;
    const venueId = (this.data.markerVenueIds || [])[markerId - 1];
    if (venueId) this.openVenue(venueId);
  },

  onCalloutTap(e) {
    this.onMarkerTap(e);
  },

  onGoSubmit() {
    wx.navigateTo({ url: '/pages/venue-submit/venue-submit' });
  },

  onOpenDetail(e) {
    const venueId = (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '';
    this.openVenue(venueId);
  },

  openVenue(venueId) {
    if (!venueId) return;
    wx.navigateTo({ url: '/pages/venue-detail/venue-detail?venueId=' + encodeURIComponent(venueId) });
  }
});
