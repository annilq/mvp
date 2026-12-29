const api = require('../../utils/api');

const NEARBY_RADIUS_KM = 5;
const ANY = '';

function unique(values) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
}

function regionOptions(venues, province, city) {
  const regions = (venues || []).map(v => v.region || {}).filter(r => r.province);
  const provinces = unique(regions.map(r => r.province));
  const cities = unique(regions.filter(r => !province || r.province === province).map(r => r.city));
  const districts = unique(regions.filter(r => (!province || r.province === province)
    && (!city || r.city === city)).map(r => r.district));
  return { provinces, cities, districts };
}

function formatDistance(km) {
  return km < 1 ? Math.round(km * 1000) + ' m' : (Math.round(km * 10) / 10) + ' km';
}

function decorate(venue, withDistance) {
  const photoId = venue.photoIds && venue.photoIds[0] ? venue.photoIds[0] : '';
  const card = {
    _id: venue._id,
    name: venue.name || '未命名场馆',
    address: (venue.location && venue.location.address) || '',
    photoId,
    thumbnail: ''
  };
  if (withDistance && typeof venue.distanceKm === 'number') card.distanceText = formatDistance(venue.distanceKm);
  return card;
}

function locationFallbackError(raw) {
  const msg = String((raw && (raw.errMsg || raw.message)) || raw || '');
  const denied = /auth deny|denied|authorize|permission|privacy/i.test(msg);
  const err = new Error(denied ? '未获取定位权限，已切换为按省市区筛选' : '暂时无法获取定位，已切换为按省市区筛选');
  err.isLocationFallback = true;
  return err;
}

Page({
  data: {
    subTab: 'nearby',
    venues: [],
    loading: true,
    error: '',
    truncated: false,
    locationHint: '',
    province: ANY,
    city: ANY,
    district: ANY,
    provinceOptions: [ANY],
    cityOptions: [ANY],
    districtOptions: [ANY],
    provinceIndex: 0,
    cityIndex: 0,
    districtIndex: 0
  },

  catalog: null,
  loadedOnce: false,

  onLoad() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    this.load();
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    if (this.loadedOnce) this.load();
  },

  onPullDownRefresh() {
    this.load(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  load(refreshCatalog) {
    this.loadedOnce = true;
    return this.data.subTab === 'nearby' ? this.loadNearby() : this.loadAll(refreshCatalog);
  },

  onSwitchSubTab(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.subTab) return;
    this.setData({ subTab: mode, error: '', loading: true, venues: [] }, () => this.load());
  },

  onRegionChange(e) {
    const level = e.currentTarget.dataset.level;
    const idx = Number(e.detail.value);
    const options = level === 'province' ? this.data.provinceOptions
      : level === 'city' ? this.data.cityOptions : this.data.districtOptions;
    const value = options[idx] || ANY;
    const next = {
      province: level === 'province' ? value : this.data.province,
      city: level === 'city' ? value : (level === 'province' ? ANY : this.data.city),
      district: level === 'district' ? value : ANY,
      provinceIndex: level === 'province' ? idx : 0,
      cityIndex: level === 'city' ? idx : 0,
      districtIndex: level === 'district' ? idx : 0
    };
    this.setData(next, () => {
      this.refreshRegionOptions();
      this.loadAll();
    });
  },

  refreshRegionOptions() {
    const opts = regionOptions(this.catalog, this.data.province, this.data.city);
    this.setData({
      provinceOptions: [ANY].concat(opts.provinces),
      cityOptions: [ANY].concat(opts.cities),
      districtOptions: [ANY].concat(opts.districts)
    });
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

  renderVenues(result, withDistance) {
    const raw = result.venues || [];
    const cards = raw.map(v => decorate(v, withDistance));
    return api.resolveAvatars(raw.map(v => v.photoIds && v.photoIds[0])).then(map => {
      cards.forEach(card => { card.thumbnail = map[card.photoId] || ''; });
      this.setData({ venues: cards, truncated: !!result.truncated, loading: false, error: '' });
    });
  },

  loadNearby() {
    this.setData({ loading: true, error: '', locationHint: '' });
    return this.getLocation()
      .then(coords => api.call('listNearbyVenues', Object.assign({ radius: NEARBY_RADIUS_KM }, coords)))
      .then(result => this.renderVenues(result, true))
      .catch(e => {
        if (e.isLocationFallback) {
          this.setData({ subTab: 'all', locationHint: e.message, error: '' }, () => this.loadAll());
          return undefined;
        }
        this.setData({ loading: false, error: e.message || '加载附近球场失败' });
      });
  },

  loadAll(refreshCatalog) {
    this.setData({ loading: true, error: '' });
    const filters = {};
    if (this.data.province) filters.province = this.data.province;
    if (this.data.city) filters.city = this.data.city;
    if (this.data.district) filters.district = this.data.district;
    const hasFilter = !!(filters.province || filters.city || filters.district);
    const catalogPromise = (!this.catalog || refreshCatalog || !hasFilter)
      ? api.call('listAllVenues', {}).then(result => {
        this.catalog = result.venues || [];
        return result;
      })
      : Promise.resolve(null);
    return catalogPromise.then(unfiltered => {
      this.refreshRegionOptions();
      return hasFilter ? api.call('listAllVenues', filters) : unfiltered;
    }).then(result => this.renderVenues(result, false))
      .catch(e => this.setData({ loading: false, error: e.message || '加载球场列表失败' }));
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
