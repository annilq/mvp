// 省市区唯一权威配置由 regions.json 维护，修改后重新部署 api 云函数生效。
// 编码采用 GB/T 2260 行政区划代码，查询与写入均按编码或规范名称精确匹配。
const tree = require('./regions.json');
const { fail } = require('./helpers');

const byCode = Object.create(null);
const provinces = [];

function indexNode(node, level, parent, root) {
  const entry = {
    code: node.code,
    name: node.name,
    level,
    parentCode: parent ? parent.code : '',
    provinceCode: level === 1 ? node.code : root.code,
    cityCode: level === 2 ? node.code : '',
    districtCode: level === 3 ? node.code : '',
    children: node.children || []
  };
  byCode[node.code] = entry;
  (node.children || []).forEach(child => indexNode(child, level + 1, entry, level === 1 ? entry : root));
  return entry;
}

tree.forEach(p => provinces.push(indexNode(p, 1, null, null)));

function exactText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function findByNames(province, city, district) {
  const p = provinces.find(x => x.name === province);
  if (!p) return null;
  const c = p.children.find(x => byCode[x.code] && byCode[x.code].name === city);
  if (!c) return null;
  const d = byCode[c.code].children.find(x => byCode[x.code] && byCode[x.code].name === district);
  if (!d) return null;
  return { provinceCode: p.code, cityCode: c.code, districtCode: d.code };
}

function fromCodes(provinceCode, cityCode, districtCode) {
  const p = byCode[provinceCode];
  const c = byCode[cityCode];
  const d = byCode[districtCode];
  if (!p || p.level !== 1 || !c || c.level !== 2 || !d || d.level !== 3) return null;
  if (c.parentCode !== p.code || d.parentCode !== c.code) return null;
  return { provinceCode: p.code, cityCode: c.code, districtCode: d.code };
}

function labelOf(codes) {
  return {
    province: byCode[codes.provinceCode].name,
    city: byCode[codes.cityCode].name,
    district: byCode[codes.districtCode].name
  };
}

function normalizeRegion(value) {
  if (!value || typeof value !== 'object') fail('BAD_REGION');
  const pCode = exactText(value.provinceCode);
  const cCode = exactText(value.cityCode);
  const dCode = exactText(value.districtCode);
  const pName = exactText(value.province);
  const cName = exactText(value.city);
  const dName = exactText(value.district);

  let codes = null;
  if (pCode || cCode || dCode) {
    if (!pCode || !cCode || !dCode) fail('BAD_REGION');
    codes = fromCodes(pCode, cCode, dCode);
  } else if (pName || cName || dName) {
    if (!pName || !cName || !dName) fail('BAD_REGION');
    codes = findByNames(pName, cName, dName);
  }
  if (!codes) fail('BAD_REGION');
  const labels = labelOf(codes);
  if (pName && pName !== labels.province) fail('BAD_REGION');
  if (cName && cName !== labels.city) fail('BAD_REGION');
  if (dName && dName !== labels.district) fail('BAD_REGION');
  return Object.assign(labels, codes);
}

// 查询条件同样走权威配置，返回规范编码与规范名称，供精确匹配使用。
function normalizeFilter(input) {
  if (!input || typeof input !== 'object') return null;
  const codes = {
    provinceCode: exactText(input.provinceCode),
    cityCode: exactText(input.cityCode),
    districtCode: exactText(input.districtCode)
  };
  const names = {
    province: exactText(input.province),
    city: exactText(input.city),
    district: exactText(input.district)
  };
  if (!codes.provinceCode && !codes.cityCode && !codes.districtCode
    && !names.province && !names.city && !names.district) return null;

  const p = codes.provinceCode || names.province;
  const c = codes.cityCode || names.city;
  const d = codes.districtCode || names.district;
  if (!p) fail('BAD_REGION');
  const province = byCode[p] && byCode[p].level === 1 ? byCode[p] : provinces.find(x => x.name === p);
  if (!province) fail('BAD_REGION');
  let city = null;
  if (c) {
    city = byCode[c] && byCode[c].level === 2 && byCode[c].parentCode === province.code
      ? byCode[c]
      : province.children.find(x => x.name === c);
    if (!city) fail('BAD_REGION');
  }
  let district = null;
  if (d) {
    if (!city) fail('BAD_REGION');
    district = byCode[d] && byCode[d].level === 3 && byCode[d].parentCode === city.code
      ? byCode[d]
      : city.children.find(x => x.name === d);
    if (!district) fail('BAD_REGION');
  }
  const out = { province: province.name, provinceCode: province.code };
  if (city) { out.city = city.name; out.cityCode = city.code; }
  if (district) { out.district = district.name; out.districtCode = district.code; }
  return out;
}

// 兼容历史无编码数据，同时只允许命中规范编码或规范名称，不做模糊匹配。
function filterQueries(normalized, baseWhere) {
  const base = Object.assign({}, baseWhere || {});
  const codeWhere = Object.assign({}, base);
  const nameWhere = Object.assign({}, base);
  for (const key of ['province', 'city', 'district']) {
    if (normalized[key + 'Code']) codeWhere['region.' + key + 'Code'] = normalized[key + 'Code'];
    if (normalized[key]) nameWhere['region.' + key] = normalized[key];
  }
  return [codeWhere, nameWhere];
}

function matchesFilter(venue, normalized) {
  if (!normalized) return true;
  const region = (venue && venue.region) || {};
  return ['province', 'city', 'district'].every(key => {
    if (normalized[key + 'Code']) {
      if (region[key + 'Code']) return region[key + 'Code'] === normalized[key + 'Code'];
      return region[key] === normalized[key];
    }
    return !normalized[key] || region[key] === normalized[key];
  });
}

function sameRegion(a, b) {
  if (!a || !b) return false;
  if (a.districtCode && b.districtCode) return a.districtCode === b.districtCode;
  if (a.cityCode && b.cityCode && (!a.districtCode || !b.districtCode)) {
    return a.cityCode === b.cityCode && a.district === b.district;
  }
  return a.province === b.province && a.city === b.city && a.district === b.district;
}

function getTree() {
  return tree;
}

function getChildren(parentCode) {
  const code = exactText(parentCode);
  if (!code) return tree;
  const node = byCode[code];
  return node ? node.children : [];
}

function regionQueries(normalized) {
  const queries = [];
  if (normalized.cityCode) queries.push({ 'region.cityCode': normalized.cityCode });
  if (normalized.districtCode) queries.push({ 'region.districtCode': normalized.districtCode });
  if (normalized.city) queries.push({ 'region.city': normalized.city });
  if (normalized.district) queries.push({ 'region.district': normalized.district });
  return queries;
}

module.exports = {
  getTree,
  getChildren,
  normalizeRegion,
  normalizeFilter,
  filterQueries,
  matchesFilter,
  sameRegion,
  regionQueries
};
