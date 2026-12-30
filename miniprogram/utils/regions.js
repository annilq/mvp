// 省市区选项来自云函数下发的权威配置文件，客户端只缓存与选择，不做模糊匹配。
const api = require('./api');

const STORAGE_KEY = 'themvpis_region_tree_v1';
let memoryTree = null;

function normalizeTree(raw) {
  return Array.isArray(raw) ? raw : [];
}

function loadTree(force) {
  if (!force && memoryTree) return Promise.resolve(memoryTree);
  return api.call('getRegionConfig').then(r => {
    memoryTree = normalizeTree(r && r.tree);
    try { wx.setStorageSync(STORAGE_KEY, memoryTree); } catch (e) {}
    return memoryTree;
  }).catch(() => {
    if (memoryTree) return memoryTree;
    try { return normalizeTree(wx.getStorageSync(STORAGE_KEY)); } catch (e) { return []; }
  });
}

function childrenOf(tree, code) {
  if (!code) return tree || [];
  const list = tree || [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].code === code) return Array.isArray(list[i].children) ? list[i].children : [];
    const nested = list[i].children || [];
    for (let j = 0; j < nested.length; j++) {
      if (nested[j].code === code) return Array.isArray(nested[j].children) ? nested[j].children : [];
    }
  }
  return [];
}

function optionsAt(tree, provinceCode, cityCode) {
  const provinces = tree || [];
  const province = provinces.find(p => p.code === provinceCode) || null;
  const cities = province ? (province.children || []) : [];
  const city = cities.find(c => c.code === cityCode) || null;
  const districts = city ? (city.children || []) : [];
  return { provinces, cities, districts };
}

function namesByCodes(tree, codes) {
  const c = codes || {};
  const found = optionsAt(tree, c.provinceCode, c.cityCode);
  const province = found.provinces.find(x => x.code === c.provinceCode);
  const city = found.cities.find(x => x.code === c.cityCode);
  const district = found.districts.find(x => x.code === c.districtCode);
  if (!province || !city || !district) return null;
  return {
    province: province.name,
    city: city.name,
    district: district.name,
    provinceCode: province.code,
    cityCode: city.code,
    districtCode: district.code
  };
}

function codesByNames(tree, names) {
  const n = names || {};
  const province = (tree || []).find(p => p.name === n.province);
  if (!province) return null;
  const city = (province.children || []).find(c => c.name === n.city);
  if (!city) return null;
  const district = (city.children || []).find(d => d.name === n.district);
  if (!district) return null;
  return {
    province: province.name,
    city: city.name,
    district: district.name,
    provinceCode: province.code,
    cityCode: city.code,
    districtCode: district.code
  };
}

function selectFromAddress(tree, address) {
  const text = typeof address === 'string' ? address : '';
  if (!text) return null;
  const provinces = (tree || []).filter(p => text.indexOf(p.name) >= 0);
  for (let i = 0; i < provinces.length; i++) {
    const province = provinces[i];
    const cities = (province.children || []).filter(c => c.name !== '市辖区' && c.name !== '县'
      && c.name !== '省直辖县级行政区划' && text.indexOf(c.name) >= 0);
    for (let j = 0; j < cities.length; j++) {
      const city = cities[j];
      const districts = (city.children || []).filter(d => text.indexOf(d.name) >= 0);
      if (districts.length) {
        return {
          province: province.name, city: city.name, district: districts[0].name,
          provinceCode: province.code, cityCode: city.code, districtCode: districts[0].code
        };
      }
    }
  }
  return null;
}

module.exports = {
  loadTree,
  childrenOf,
  optionsAt,
  namesByCodes,
  codesByNames,
  selectFromAddress
};
