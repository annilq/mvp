const api = require('../../utils/api');
const regionUtil = require('../../utils/regions');
const privacy = require('../../utils/privacy');

const NEARBY_RADIUS_KM = 5;
const ANY = '';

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
    province: ANY, city: ANY, district: ANY,
    provinceCode: ANY, cityCode: ANY, districtCode: ANY,
    provinceOptions: [], cityOptions: [], districtOptions: [],
    provinceIndex: 0, cityIndex: 0, districtIndex: 0,
    regionError: ''
  },

  regionTree: [],
  loadedOnce: false,

  onLoad() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    this.loadRegions().then(() => {
      this._regionsLoaded = true;
      if (privacy.hasAccepted()) this.load();
    });
  },

  onPrivacyAccepted() {
    if (this._regionsLoaded) this.load();
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    if (this.loadedOnce) this.load();
  },

  onPullDownRefresh() {
    this.load(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  loadRegions(force) {
    return regionUtil.loadTree(force).then(tree => {
      this.regionTree = tree || [];
      this.refreshRegionOptions();
      if (!this.regionTree.length) this.setData({ regionError: '省市区配置加载失败，请重试' });
    }).catch(() => this.setData({ regionError: '省市区配置加载失败，请重试' }));
  },

  onRetryRegions() {
    this.setData({ regionError: '' });
    return this.loadRegions(true).then(() => this.load());
  },

  load(refreshRegions) {
    this.loadedOnce = true;
    if (refreshRegions) return this.loadRegions(true).then(() => this.loadPage());
    return this.loadPage();
  },

  loadPage() {
    return this.data.subTab === 'nearby' ? this.loadNearby() : this.loadAll();
  },

  onSwitchSubTab(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.subTab) return;
    this.setData({ subTab: mode, error: '', loading: true, venues: [] }, () => this.load());
  },

  refreshRegionOptions() {
    const opts = regionUtil.optionsAt(this.regionTree, this.data.provinceCode, this.data.cityCode);
    const indexOf = (list, code) => (code ? list.findIndex(x => x.code === code) : -1);
    const selected = (list, code) => {
      const idx = indexOf(list, code);
      return idx >= 0 ? list[idx] : null;
    };
    const province = selected(opts.provinces, this.data.provinceCode);
    const city = selected(opts.cities, this.data.cityCode);
    const district = selected(opts.districts, this.data.districtCode);
    this.setData({
      provinceOptions: [{ code: ANY, name: '全部省份' }].concat(opts.provinces),
      cityOptions: [{ code: ANY, name: '全部城市' }].concat(opts.cities),
      districtOptions: [{ code: ANY, name: '全部区县' }].concat(opts.districts),
      provinceIndex: indexOf(opts.provinces, this.data.provinceCode) + 1,
      cityIndex: indexOf(opts.cities, this.data.cityCode) + 1,
      districtIndex: indexOf(opts.districts, this.data.districtCode) + 1,
      province: province ? province.name : ANY,
      city: city ? city.name : ANY,
      district: district ? district.name : ANY
    });
  },

  onRegionChange(e) {
    const level = e.currentTarget.dataset.level;
    const idx = Number(e.detail.value);
    const options = level === 'province' ? this.data.provinceOptions
      : level === 'city' ? this.data.cityOptions : this.data.districtOptions;
    const picked = idx > 0 ? options[idx] : null;
    const next = {
      provinceCode: this.data.provinceCode,
      cityCode: this.data.cityCode,
      districtCode: this.data.districtCode,
      provinceIndex: level === 'province' ? Number(e.detail.value) : 0,
      cityIndex: level === 'city' ? Number(e.detail.value) : 0,
      districtIndex: level === 'district' ? Number(e.detail.value) : 0
    };
    if (level === 'province') {
      next.provinceCode = picked ? picked.code : ANY;
      next.cityCode = ANY;
      next.districtCode = ANY;
    } else if (level === 'city') {
      next.cityCode = picked ? picked.code : ANY;
      next.districtCode = ANY;
    } else {
      next.districtCode = picked ? picked.code : ANY;
    }
    this.setData(next, () => {
      this.refreshRegionOptions();
      this.loadAll();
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

  loadAll() {
    this.setData({ loading: true, error: '' });
    const filters = {};
    if (this.data.provinceCode) filters.provinceCode = this.data.provinceCode;
    if (this.data.cityCode) filters.cityCode = this.data.cityCode;
    if (this.data.districtCode) filters.districtCode = this.data.districtCode;
    return api.call('listAllVenues', filters)
      .then(result => this.renderVenues(result, false))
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
